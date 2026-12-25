import {EPISODIC_MAX_EPISODES} from '../lib/episodic-limits.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import {createMemoryRetriever} from '../lib/memory-retriever.mjs'

const baseMemories=[
  {id:'m-owner',text:'鱼鱼曾和主人讨论过小猫的名字',importance:.8,source:'owner-manual',visibility:'private',createdAt:'2026-10-01T00:00:00.000Z'},
  {id:'m-public',text:'鱼鱼公开表达过对猫咪绘本的兴趣',importance:.7,source:'owner-public-approved',visibility:'public',publicApproved:true,createdAt:'2026-10-02T00:00:00.000Z'},
  {id:'m-private',text:'某位好友私信中的敏感私人内容',importance:.8,source:'owner-manual',visibility:'private',createdAt:'2026-10-03T00:00:00.000Z'},
  {id:'m-interest',text:'对某主题有兴趣',importance:.5,source:'life-interest',memoryKind:'interest',tags:['猫咪绘本'],createdAt:'2026-10-04T00:00:00.000Z'},
]
const episodes=[
  {id:'ep-owner',summary:'鱼鱼曾和主人聊过小猫的名字',kind:'social',stage:'clear',at:'2026-10-05T00:00:00.000Z'},
  {id:'ep-friend',summary:'鱼鱼与 UID 123 的私信共同经历',kind:'private-social',stage:'clear',at:'2026-10-06T00:00:00.000Z'},
  {id:'ep-other',summary:'UID 456 的私人经历不可访问',kind:'private-social',stage:'clear',at:'2026-10-07T00:00:00.000Z'},
  {id:'ep-watch',bvid:'BV1234567890',summary:'鱼鱼记得一条公开视频中的猫咪',kind:'watch',stage:'clear',at:'2026-10-08T00:00:00.000Z'},
]
function createFixture({onSemantic=()=>{},getMemories=()=>baseMemories}={}){
 const calls=[]
 const getEpisodeCandidates=opts=>{
  calls.push({...opts})
  let rows=[]
  if(opts.domain==='main-session')rows=[episodes[0],episodes[3]]
  else if(opts.domain==='bili-life')rows=[episodes[0],episodes[3]]
  else if(opts.domain==='bili-dm'&&opts.actorUid==='123'&&opts.role==='friend')rows=[episodes[1]]
  else if(opts.domain==='bili-dm'&&opts.actorUid==='456'&&opts.role==='friend')rows=[episodes[2]]
  if(Array.isArray(opts.ids))rows=rows.filter(x=>opts.ids.includes(x.id))
  if(Array.isArray(opts.kinds))rows=rows.filter(x=>opts.kinds.includes(x.kind))
  return rows.slice(0,opts.limit||48)
 }
 const semanticSearch=async(query,candidates,options)=>{
  onSemantic(query,candidates,options)
  const selected=candidates.filter(x=>/猫|小猫|绘本|橘子宠物/.test(x.text)).map((x,i)=>({id:x.id,score:.92-i*.03}))
  return {ready:true,items:selected.slice(0,options.limit||12)}
 }
 const retriever=createMemoryRetriever({
  getMemories,
  getConfig:()=>({mainSessionMemoryEnabled:true,mainSessionMemoryEmbeddingEnabled:true,mainSessionMemoryMaxItems:6,mainSessionMemoryMaxChars:1600,mainSessionMemoryCandidates:48,mainSessionMemorySearchDailyLimit:20}),
  getEpisodes:()=>[],getEpisodeCandidates,
  getPrivateInsights:({actorUid,role,domain})=>domain==='bili-dm'&&role==='friend'&&actorUid==='123'?[{id:'insight-123',text:'鱼鱼记得 UID 123 曾表达过喜欢猫咪绘本'}]:[],
  getPrivateInsightCandidates:({actorUid,role,domain})=>domain==='bili-dm'&&role==='friend'&&actorUid==='123'?[{id:'insight-123',text:'鱼鱼记得 UID 123 曾表达过喜欢猫咪绘本'}]:[],
  semanticSearch,getAccount:()=>({activeUid:'999',oldUids:[]}),
 })
 return {retriever,calls}
}

test('主 Session 先用当前授权候选做本地向量召回，并在异步后重新核验记忆',async()=>{
 const {retriever,calls}=createFixture()
 const result=await retriever.retrieve('那只小动物后来怎么样了','chat')
 assert.equal(result.usedEmbedding,true)
 assert.equal(result.reason,'embedding')
 assert.match(result.context,/小猫/)
 assert.ok(calls.some(x=>x.domain==='main-session'&&x.limit===EPISODIC_MAX_EPISODES))
})

test('主人私信的异步主动回忆使用本地 Embedding，并仍只返回实时账本中的 ID',async()=>{
 const {retriever}=createFixture()
 const result=await retriever.ownerSearchAsync('那个小动物的名字',{limit:6})
 assert.equal(result.usedEmbedding,true)
 assert.ok(result.items.some(x=>x.id==='m-owner'||x.id==='memory:m-owner'))
})

test('普通社交语义候选不包含私有记忆，只检索当前账号可见的公开记忆和经历',async()=>{
 let observed=[]
 const {retriever}=createFixture({onSemantic:(q,candidates)=>{observed=candidates.map(x=>x.id)}})
 const result=await retriever.socialContextAsync('猫咪绘本',{actorUid:'123',role:'friend',maxItems:6})
 assert.match(result,/猫咪绘本/)
 assert.ok(observed.includes('memory:m-public'))
 assert.ok(observed.includes('episode:ep-owner'))
 assert.equal(observed.includes('memory:m-private'),false)
 assert.equal(observed.includes('episode:ep-friend'),false)
})

test('短自然主题的语义视频命中不受词表门禁，仍按当前作用域和排除项过滤',async()=>{
 const {retriever,calls}=createFixture()
 const result=await retriever.socialContextAsync('猫咪',{actorUid:'123',role:'friend',maxItems:6})
 assert.match(result,/公开视频经历/)
 assert.match(result,/鱼鱼记得一条公开视频中的猫咪/)
 assert.doesNotMatch(result,/私人经历|私信共同经历/)
 assert.ok(calls.some(x=>x.domain==='bili-life'&&x.actorUid==='123'&&x.ids?.includes('ep-watch')))
 const excluded=await retriever.socialContextAsync('猫咪',{actorUid:'123',role:'friend',maxItems:6,excludeVideoBvids:['BV1234567890']})
 assert.doesNotMatch(excluded,/鱼鱼记得一条公开视频中的猫咪/)
})

test('好友私信私有回忆按当前 UID 隔离，不能召回另一 UID 的私信',async()=>{
 const {retriever,calls}=createFixture()
 const result=await retriever.privateContextAsync({uid:'123',role:'friend',query:'猫咪绘本'})
 assert.match(result,/UID 123/)
 assert.equal(result.includes('UID 456'),false)
 assert.ok(calls.some(x=>x.domain==='bili-dm'&&x.role==='friend'&&x.actorUid==='123'&&x.kinds?.includes('private-social')))
})

test('语义检索候选被删除后，异步返回不会复活旧记忆',async()=>{
 let rows=[{...baseMemories[0],text:'鱼鱼曾和主人聊过名为橘子宠物的事情'}]
 const {retriever}=createFixture({getMemories:()=>rows,onSemantic:()=>{rows=[]}})
 const result=await retriever.retrieve('橘子宠物是什么','chat')
 assert.equal(result.context.includes('橘子宠物'),false)
 assert.equal(result.memories.some(x=>x.id==='m-owner'),false)
})


test('显式跨类别回忆共享预算，自述不进入共享向量或自动上下文，等待后重读活跃自述',async()=>{
 let rows=[{id:'self-1',text:'【自主记录·技能学习】学习珍珠贝母绘本装帧',source:'main-session-self-report',visibility:'private-session',publicApproved:false,importance:.8}]
 let observed=[],release
 const wait=new Promise(r=>release=r)
 const config={mainSessionMemoryEnabled:true,mainSessionMemoryEmbeddingEnabled:true,mainSessionMemoryMaxItems:2,mainSessionMemoryMaxChars:800}
 const retriever=createMemoryRetriever({getMemories:()=>baseMemories,getSelfMemories:()=>rows,getConfig:()=>config,
  semanticSearch:async(q,candidates)=>{observed=candidates;await wait;return {ready:true,items:[{id:'memory:m-owner',score:.9}]}}})
 const pending=retriever.retrieve('珍珠贝母','chat',{includeSelf:true});release()
 const result=await pending
 assert.ok(result.ids.includes('self-1'));assert.match(result.context,/未独立核验/);assert.ok(result.ids.length+result.episodeIds.length<=2);assert.ok(result.context.length<=800)
 assert.ok(observed.every(x=>!x.text.includes('珍珠贝母')))
 assert.doesNotMatch(retriever.localContext('珍珠贝母','chat'),/珍珠贝母/)
 const ordinary=await retriever.retrieve('珍珠贝母','video',{includeSelf:true});assert.doesNotMatch(ordinary.context,/珍珠贝母/)
 rows=[];assert.doesNotMatch((await retriever.retrieve('珍珠贝母','manual',{includeSelf:true})).context,/珍珠贝母/)
})


test('主人私信的词法备用回忆在向量等待中更新后不复述旧事实或旧经历',async()=>{
 let memories=[{id:'m-corrected',text:'小猫以前叫团子',source:'owner-manual',importance:.8}]
 let records=[{id:'e-corrected',summary:'小猫以前住在北边',kind:'social',stage:'clear',at:'2026-10-05T00:00:00.000Z'}]
 let semanticCalls=0
 const r=createMemoryRetriever({getMemories:()=>memories,getConfig:()=>({mainSessionMemoryEnabled:true,mainSessionMemoryEmbeddingEnabled:true}),
  getEpisodes:()=>records,getEpisodeCandidates:opts=>records.filter(e=>!opts.ids||opts.ids.includes(e.id)),
  semanticSearch:async()=>{semanticCalls++;memories=[{...memories[0],text:'小猫现在叫栗子'}];records=[{...records[0],summary:'小猫现在住在南边'}];return {ready:true,items:[]}}})
 const result=await r.ownerSearchAsync('小猫')
 assert.equal(semanticCalls,1)
 assert.equal(result.items.length,2)
 const text=result.items.map(x=>x.summary).join(' ')
 assert.match(text,/栗子/);assert.match(text,/南边/)
 assert.doesNotMatch(text,/团子|北边/)
})

test('主人私信的词法备用回忆在事实修订后不再相关时不强行填充',async()=>{
 let memories=[{id:'m-corrected',text:'喜欢海边散步',source:'owner-manual',importance:.8}]
 const r=createMemoryRetriever({getMemories:()=>memories,getConfig:()=>({mainSessionMemoryEnabled:true,mainSessionMemoryEmbeddingEnabled:true}),
  semanticSearch:async()=>{memories=[{...memories[0],text:'喜欢森林徒步'}];return {ready:true,items:[]}}})
 const result=await r.ownerSearchAsync('海边散步')
 assert.deepEqual(result.items,[])
})

test('普通显式主人回忆复用通用经历适配器，自动及公开上下文仍不读取私有经历',async()=>{
 const config={mainSessionMemoryEnabled:true,mainSessionMemoryEmbeddingEnabled:true,mainSessionMemoryMaxItems:6,mainSessionMemoryMaxChars:1600}
 let calls=0
 const r=createMemoryRetriever({getMemories:()=>[],getSelfMemories:()=>[],getConfig:()=>config,
  getAssociationScope:()=>({accountTag:'0123456789abcdef',epoch:1}),
  getOwnerExperienceRecall:async({query,limit,maxChars,isCurrent})=>{calls++;assert.equal(query,'天体研究');assert.equal(limit,2);assert.equal(maxChars,800);assert.equal(isCurrent(),true);return [
   {id:'general-1',kind:'experience',stage:'fuzzy',summary:'仍记得学习星空观测的经历'},
   {id:'general-2',kind:'experience',stage:'forgotten',summary:'不得返回的旧正文'},
   {id:'general-3',kind:'experience',stage:'trace',summary:'关于星图的残留印象'},
  ]}})
 assert.doesNotMatch(r.localContext('天体研究','chat'),/星空/)
 await r.retrieve('天体研究','chat')
 await r.retrieve('天体研究','video',{includeSelf:true})
 assert.equal(calls,0)
 const result=await r.retrieve('天体研究','chat',{includeSelf:true})
 assert.equal(calls,1);assert.match(result.context,/当前可衰减的私有经历/);assert.match(result.context,/星空观测/)
 assert.doesNotMatch(result.context,/不得返回/);assert.deepEqual(result.episodeIds,['general-1','general-3'])
})

test('普通显式通用经历读取等待期间账号变更则丢弃整个旧读取结果',async()=>{
 let epoch=1
 const r=createMemoryRetriever({getMemories:()=>[],getSelfMemories:()=>[],getConfig:()=>({mainSessionMemoryEnabled:true}),
  getAssociationScope:()=>({accountTag:'0123456789abcdef',epoch}),
  getOwnerExperienceRecall:async({isCurrent})=>{assert.equal(isCurrent(),true);epoch++;assert.equal(isCurrent(),false);return [{id:'general-1',kind:'experience',stage:'clear',summary:'旧身份经历'}]}})
 const result=await r.retrieve('旧身份经历','manual',{includeSelf:true})
 assert.equal(result.reason,'disabled');assert.equal(result.context,'');assert.deepEqual(result.episodeIds,[])
})


test('私密向量排名等待期间同一 ID 阶段和正文改变，不使用旧排名',async()=>{
 let rows=[{id:'private-old',summary:'清晰旧私密内容',stage:'clear',kind:'private-social'},{id:'private-live',summary:'真实当前内容',stage:'clear',kind:'private-social'}]
 const retriever=createMemoryRetriever({getMemories:()=>[],getEpisodes:()=>[],getConfig:()=>({mainSessionMemoryEnabled:true,mainSessionMemoryEmbeddingEnabled:true}),getEpisodeCandidates:()=>rows,
  getPrivateInsights:()=>[],getPrivateInsightCandidates:()=>[],semanticSearch:async()=>{rows=[{...rows[0],stage:'fuzzy',summary:'模糊新印象'},rows[1]];return {ready:true,items:[{id:'episode:private-old',score:.99},{id:'episode:private-live',score:.8}]}}})
 const result=await retriever.privateContextAsync({uid:'123',role:'friend',query:'私密经历'})
 assert.match(result,/真实当前内容/);assert.doesNotMatch(result,/旧私密内容|模糊新印象/)
})


test('私密词法回忆保留活体降质印象，但失效向量排名不再给它优先位置',async()=>{
 const fresh={id:'fresh',summary:'木船制作 木船模型',stage:'clear',kind:'private-social'}
 const old={id:'same',summary:'原先清晰的木船细节',stage:'clear',kind:'private-social'}
 const faded={...old,summary:'模糊的交流印象',stage:'fuzzy'}
 let rows=[old,fresh]
 const r=createMemoryRetriever({getMemories:()=>[],getConfig:()=>({mainSessionMemoryEnabled:true,mainSessionMemoryEmbeddingEnabled:true}),
  getEpisodes:()=>rows,getEpisodeCandidates:({ids}={})=>rows.filter(row=>!ids||ids.includes(row.id)),
  semanticSearch:async()=>{rows=[faded,fresh];return {ready:true,items:[{id:'episode:same',score:.99}]}}})
 const result=await r.privateContextAsync({uid:'123',role:'friend',query:'木船制作'})
 assert.match(result,/^- 木船制作 木船模型\n- 模糊的交流印象$/)
})

test('私密认识修正后可按原词法回忆，但不继承旧正文的向量次序',async()=>{
 const first={id:'first',text:'我逐渐理解木船制作'}
 const old={id:'same',text:'我曾理解木船模型'}
 const revised={...old,text:'我对话题有了新的认识'}
 let rows=[old,first]
 const r=createMemoryRetriever({getMemories:()=>[],getConfig:()=>({mainSessionMemoryEnabled:true,mainSessionMemoryEmbeddingEnabled:true}),
  getPrivateInsights:()=>rows,getPrivateInsightCandidates:()=>rows,
  semanticSearch:async()=>{rows=[revised,first];return {ready:true,items:[{id:'private-insight:same',score:.99}]}}})
 const result=await r.privateContextAsync({uid:'123',role:'friend',query:'木船制作'})
 assert.match(result,/^- 我逐渐理解木船制作\n- 我对话题有了新的认识$/)
})

test('私密向量在途关闭使用当前词法回退，不提供只由旧向量选中的内容',async()=>{
 let embedding=true
 const lexical={id:'local',summary:'木船制作的当前记忆',stage:'clear',kind:'private-social'}
 const semantic={id:'semantic',summary:'仅旧向量找到的记录',stage:'clear',kind:'private-social'}
 const r=createMemoryRetriever({getMemories:()=>[],getConfig:()=>({mainSessionMemoryEnabled:true,mainSessionMemoryEmbeddingEnabled:embedding}),
  getEpisodes:()=>[lexical],getEpisodeCandidates:({ids}={})=>[lexical,semantic].filter(row=>!ids||ids.includes(row.id)),
  semanticSearch:async()=>{embedding=false;return {ready:true,items:[{id:'episode:semantic',score:.99}]}}})
 assert.equal(await r.privateContextAsync({uid:'123',role:'friend',query:'木船制作'}),'- '+lexical.summary)
})

test('时间约束私密召回在向量开关关闭后保留日期限制与原时间次序',async()=>{
 let embedding=true,calls=0
 const row=(id,at)=>({id,summary:id,at,stage:'clear',kind:'private-social'})
 const rows=[row('较早经历','2026-11-06T10:00:00Z'),row('较新经历','2026-11-06T12:00:00Z'),row('不合日期','2026-11-05T12:00:00Z')]
 const r=createMemoryRetriever({getMemories:()=>[],getConfig:()=>({mainSessionMemoryEnabled:true,mainSessionMemoryEmbeddingEnabled:embedding}),
  getEpisodeCandidates:()=>rows,now:()=>Date.parse('2026-11-07T12:00:00Z'),getTimeZone:()=>'UTC',
  semanticSearch:async()=>{calls++;embedding=false;return {ready:true,items:[{id:'episode:较早经历',score:.99}]}}})
 const result=await r.privateContextAsync({uid:'123',role:'friend',query:{intent:'topic_recall',queries:['交流','经历'],time:{relative:'yesterday'},kinds:['private-social']}})
 assert.equal(result,'- 较新经历\n- 较早经历');assert.equal(calls,1)
})

test('私密在途检索不能在账号切换并切回后交付原授权代际的结果',async()=>{
 let epoch=1
 const row={id:'same',summary:'合法当前私下经历',stage:'clear',kind:'private-social'}
 const r=createMemoryRetriever({getMemories:()=>[],getConfig:()=>({mainSessionMemoryEnabled:true,mainSessionMemoryEmbeddingEnabled:true}),
  getAssociationScope:()=>({accountTag:'a'.repeat(16),epoch}),getEpisodes:()=>[row],getEpisodeCandidates:()=>[row],
  semanticSearch:async()=>{epoch+=2;return {ready:true,items:[{id:'episode:same',score:.99}]}}})
 assert.equal(await r.privateContextAsync({uid:'123',role:'friend',query:'私下经历',withReceipt:true}),'')
})

test('私密交付收据随原账号代际失效，保持原独立私信记忆开关边界',async()=>{
 let epoch=1,enabled=true
 const row={id:'same',summary:'合法当前私下经历',stage:'clear',kind:'private-social'}
 const r=createMemoryRetriever({getMemories:()=>[],getConfig:()=>({mainSessionMemoryEnabled:enabled}),getAssociationScope:()=>({accountTag:'a'.repeat(16),epoch}),
  getEpisodes:()=>[row],getEpisodeCandidates:()=>[row]})
 const get=()=>r.privateContextAsync({uid:'123',role:'friend',query:'私下经历',withReceipt:true})
 const receipt=await get();assert.equal(receipt.text,'- '+row.summary);assert.equal(receipt.validateRecall(),true)
 epoch+=2;assert.equal(receipt.validateRecall(),false)
 const fresh=await get();assert.equal(fresh.validateRecall(),true)
 enabled=false;assert.equal(fresh.validateRecall(),true);assert.equal((await get()).text,'- '+row.summary)
})


for(const channel of ['owner-search','public-social','main-session'])test('向量在途同 ID 长期正文修订，旧排名不能使无关新正文入选 '+channel,async()=>{
 let rows=[{id:'m-one',text:'喜欢海边散步',source:'owner-public-approved',visibility:'public',publicApproved:true,importance:.8}]
 const r=createMemoryRetriever({getMemories:()=>rows,getConfig:()=>({mainSessionMemoryEnabled:true,mainSessionMemoryEmbeddingEnabled:true}),
  semanticSearch:async()=>{rows=[{...rows[0],text:'喜欢森林徒步'}];return {ready:true,items:[{id:'memory:m-one',score:.99}]}}})
 if(channel==='owner-search')assert.deepEqual((await r.ownerSearchAsync('海边散步')).items,[])
 else if(channel==='public-social')assert.equal(await r.socialContextAsync('海边散步',{actorUid:'123',role:'friend'}),'')
 else assert.doesNotMatch((await r.retrieve('海边散步','manual')).context,/森林徒步/)
})

test('两条主人结构化回忆在向量关闭时不以先前词条的向量排名提供无关认识',async()=>{
 let enabled=true,turn=0
 const r=createMemoryRetriever({getMemories:()=>[{id:'m-one',text:'翻阅天文书籍',source:'owner-manual',importance:.8}],getConfig:()=>({mainSessionMemoryEnabled:true,mainSessionMemoryEmbeddingEnabled:enabled}),
  semanticSearch:async()=>{turn++;if(turn===2)enabled=false;return {ready:true,items:[{id:'memory:m-one',score:.99}]}}})
 const req={intent:'topic_recall',queries:['木船制作','工艺技巧'],kinds:['long-term']}
 const owner=await r.ownerSearchAsync(req);assert.deepEqual(owner.items,[]);assert.notEqual(owner.usedEmbedding,true);assert.equal(turn,2)
 enabled=true;turn=0
 const main=await r.retrieve(req,'manual');assert.equal(main.context,'');assert.equal(main.usedEmbedding,false);assert.equal(turn,2)
})


test('主 Session 后续合法通用经历查询等待中修订旧语义记忆，交付时重新核验实际正文',async()=>{
 let rows=[{id:'m-one',text:'喜欢海边散步',source:'owner-manual',importance:.8}]
 const r=createMemoryRetriever({getMemories:()=>rows,getSelfMemories:()=>[],getConfig:()=>({mainSessionMemoryEnabled:true,mainSessionMemoryEmbeddingEnabled:true}),
  getAssociationScope:()=>({accountTag:'a'.repeat(16),epoch:1}),getOwnerExperienceRecall:async()=>{rows=[{...rows[0],text:'喜欢森林徒步'}];return []},
  semanticSearch:async()=>({ready:true,items:[{id:'memory:m-one',score:.99}]})})
 const result=await r.retrieve('海边散步','manual',{includeSelf:true})
 assert.doesNotMatch(result.context,/森林徒步|海边散步/)
})

test('修订后词法真正相关的当前长期认识仍能正常提供，不需要重新向量化',async()=>{
 let rows=[{id:'m-one',text:'喜欢海边散步',source:'owner-manual',importance:.8}]
 let calls=0
 const r=createMemoryRetriever({getMemories:()=>rows,getConfig:()=>({mainSessionMemoryEnabled:true,mainSessionMemoryEmbeddingEnabled:true}),
  semanticSearch:async()=>{calls++;rows=[{...rows[0],text:'散步时喜欢观察海边的小鸟'}];return {ready:true,items:[{id:'memory:m-one',score:.99}]}}})
 const result=await r.retrieve('海边散步','manual')
 assert.match(result.context,/观察海边的小鸟/);assert.doesNotMatch(result.context,/喜欢海边散步/);assert.equal(calls,1)
})
