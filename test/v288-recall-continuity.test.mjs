import {createInteractionBatcher} from '../lib/interaction-batch.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,readFileSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createLifeMemoryGateway} from '../lib/life-memory-gateway.mjs'
import {createMemoryRetriever,publicVisualAssociationContext} from '../lib/memory-retriever.mjs'
import {createSocialContextAssembler} from '../lib/social-context-assembler.mjs'
const tag='a'.repeat(16),bv='BV1234567890',t0=Date.parse('2026-11-18T12:00:00Z'),day=86400000
const marker='石阶上的白纸船',later='绿色玻璃风铃',changed='蓝色陶瓷风铃'
function scene(t,{semantic=false,afterRead=()=>{}}={}){
 const dir=mkdtempSync(join(tmpdir(),'life-recall-'))
 let at=t0,account=tag,g,memories=[],epoch=1
 const config={mainSessionMemoryEnabled:true,mainSessionMemoryEmbeddingEnabled:semantic,mainSessionMemoryHalfLifeDays:30}
 const proof={},open=()=>createLifeMemoryGateway({dataDir:dir,now:()=>at,getAccountTag:()=>account,getConfig:()=>config,admitMemoryDetails:x=>x.sourceProof===proof})
 g=open();t.after(()=>{g.close();rmSync(dir,{recursive:true,force:true})})
 function watch(key,bvid=bv,title=marker){
  assert.equal(g.recordEvents([{kind:'watch',key:'video-explore:'+key,bvid,title,at,accountTag:tag,
   experience:{source:'bili-life',metadata:true,vision:true,evidenceSchema:'life-video-evidence/v1',
   visualReceipt:{source:'low-resolution-preview',frameCount:2,firstAtMs:1000,lastAtMs:9000,cid:'1001'},visualSceneNotes:['画面里出现'+title]}}]).added,1)
  return g.videoEvidenceTrace({accountTag:tag,bvid})[0].memoryId
 }
 const id=watch('initial')
 const r=createMemoryRetriever({getConfig:()=>config,getMemories:()=>memories,now:()=>at,getEpisodes:(query,o)=>g.recall({query,...o}),
  getEpisodeCandidates:o=>g.semanticCandidates(o),groupVideoEpisodes:(rows,o)=>g.videoRecallGroups(rows,o),bindEpisodeRecall:rows=>g.bindEpisodeRecall(rows),
  getVisualExperiences:o=>g.recentVisualExperienceContext(o),getVisualDetailCandidates:o=>g.visualDetailCandidates(o),getVideoDetails:o=>g.recallVideoDetails(o),
  getAssociationScope:()=>({accountTag:account,epoch}),semanticSearch:async(q,rows)=>({ready:true,items:rows.filter(row=>row.text.includes(q)).map(row=>({id:row.id,score:.93}))})})
 const a=createSocialContextAssembler({requireVoluntaryReads:true,memoryRetriever:r,getAccountTag:()=>account,getAccountEpoch:()=>epoch,
  policy:{actor:uid=>({role:uid==='11'?'owner':uid==='22'?'friend':'stranger'}),memoryScope:({uid})=>uid==='11'?'owner-private':'public-social',canViewIdentity:()=>false,canViewRelationship:()=>false},
  getPrivateLifeContext:async()=>{afterRead();return ''},logger:{warn(){}}})
 const message=(kind,uid,q,stamp,request)=>a.message({kind,uid,text:q,timestampMs:stamp,recallQueries:[q],recallRequest:request},{mode:'compact',requested:['memory']})
 const focus=(text=later,k='b')=>g.recordVerifiedFocusRevision({memoryId:id,bvid:bv,accountTag:tag,sourceRef:'focus:'+k.repeat(32),sourceProof:proof,
  review:{reviewStatus:'model-observation-not-independent-semantic-proof',startMs:2000,endMs:8000,frameTimesMs:[2300,5500],description:'画面中出现了'+text,cid:'1001'}})
 return {dir,a,id,r,watch,focus,message,memories,at:n=>at=n,change:()=>{account='b'.repeat(16);epoch++},restart:()=>{g.close();g=open()},
  search:(q=[bv],beforeAt=0)=>r.ownerContextualSearch(q,{accountTag:tag,isCurrent:()=>true,beforeAt}),
  detail:opts=>g.recallVideoDetails({accountTag:tag,bvid:bv,memoryId:id,withReceipt:true,...opts}),
  visual:(q=marker,beforeAt=0)=>r.contextualVisualRecall({accountTag:tag,queries:[q],recentFallback:false,beforeAt})}
}
test('exact owner DM receipt and single detail expire on the actual source revision',async t=>{
 const h=scene(t),search=await h.search(),detail=h.r.ownerContextualDetail('episode:'+h.id,{isCurrent:()=>true})
 for(const result of [search,detail]){assert.match(result.items[0].summary,new RegExp(marker));assert.equal(result.validateRecall(),true)}
 h.at(t0+day);h.watch('other','BV0987654321')
 assert.equal(search.validateRecall(),true)
 assert.equal(h.focus().ok,true)
 assert.deepEqual([search.validateRecall(),detail.validateRecall()],[false,false])
})
test('a later focus is not initial preview evidence, even after restart and another revision',async t=>{
 const h=scene(t)
 h.at(t0+day);assert.equal(h.focus().ok,true)
 const first=h.detail()
 assert.equal(first.fragments[0].observedAt,t0+day)
 assert.equal(first.fragments[0].observationSource,'decoded-public-video')
 h.at(t0+day*2);assert.equal(h.focus().duplicate,true)
 assert.equal(h.focus(changed,'c').shallowVersion,2)
 h.restart()
 assert.deepEqual(h.detail().fragments.map(f=>f.observedAt),[t0+day,t0+day*2])
 assert.equal(first.validateRecall(),true)
 assert.equal(h.detail({firstObservation:true}).ok,false)
})
test('the same public query across time cannot import a later observation into earlier evidence',async t=>{
 const h=scene(t);h.at(t0+day);assert.equal(h.focus().ok,true)
 const old=await h.visual(later,t0+day)
 assert.doesNotMatch(JSON.stringify(old),new RegExp(later))
 const exact=await h.search([bv],t0+day)
 assert.doesNotMatch(JSON.stringify(exact.items),new RegExp(later))
 const rows=await h.visual(later,t0+day+1)
 assert.equal(rows.length,1)
 const p=publicVisualAssociationContext(rows)[0]
 assert.equal(p.observedAt,t0);assert.equal(p.historicalDetail.observedAt,t0+day)
 assert.equal(p.historicalDetail.source,'decoded-public-video')
 assert.equal(p.source,'low-resolution-preview')
 assert.doesNotMatch(JSON.stringify(p),/memoryId|focus:|fingerprint|historicalFeeling/)
 const args={accountTag:tag,row:rows[0],selection:{bvid:bv,startMs:2000,endMs:8000},isCurrent:()=>true}
 assert.equal(h.r.readPublicVisualDetail({...args,beforeAt:t0+day}).items.length,0)
 assert.match(h.r.readPublicVisualDetail({...args,beforeAt:t0+day+1}).items[0].summary,/2026-11-19/)
})
test('a voluntary public recall remains tied to the original source after asynchronous preparation',async t=>{
 const h=scene(t)
 const c=await h.message('comment','33',marker,t0+1)
 assert.match(c.memoryContext,new RegExp(marker));assert.equal(c.validateRecall(),true)
 h.at(t0+day);h.watch('other','BV0987654321')
 assert.equal(c.validateRecall(),true)
 h.at(t0+day*300)
 assert.equal(c.validateRecall(),false)
})
test('owner knowledge correction invalidates both offered search and detail without a new model call',async t=>{
 const h=scene(t)
 h.memories.push({id:'m1',text:'旧称珊瑚灯塔',source:'manual',createdAt:new Date(t0).toISOString()})
 const old=await h.search(['珊瑚灯塔']),one=h.r.ownerContextualDetail('memory:m1',{isCurrent:()=>true})
 for(const result of [old,one]){assert.match(JSON.stringify(result.items),/珊瑚灯塔/);assert.equal(result.validateRecall(),true)}
 h.memories[0].text='更正为海岬灯塔'
 assert.deepEqual([old.validateRecall(),one.validateRecall()],[false,false])
 assert.match(JSON.stringify((await h.search(['海岬灯塔'])).items),/海岬灯塔/)
})
for(const semantic of [false,true]){
 test('a civil-day request excludes tomorrow’s revision across owner and public paths, embedding='+semantic,async t=>{
  const h=scene(t,{semantic})
  h.at(t0+day);assert.equal(h.focus().ok,true)
  const request={intent:'topic_recall',queries:[bv],kinds:['watch'],time:{day:'2026-11-18'}}
  const main=await h.r.localContextAsync(request,'chat',{withReceipt:true})
  const dm=await h.search(request,t0+day+1)
  const social=await h.message('comment','22',bv,t0+day+1,request)
  for(const [text,guard] of [[main.text,main.validateRecall],[JSON.stringify(dm.items),dm.validateRecall],[social.memoryContext,social.validateRecall]]){
   assert.match(text,new RegExp(marker));assert.doesNotMatch(text,new RegExp(later));assert.equal(guard(),true)
  }
  const current=await h.r.localContextAsync(bv,'chat',{withReceipt:true})
  assert.match(current.text,new RegExp(later));assert.equal(current.validateRecall(),true)
  h.change()
  assert.equal(main.validateRecall(),false);assert.equal(dm.validateRecall(),false);assert.equal(social.validateRecall(),false)
 })
 test('public correction and withdrawal affect only previously selected approved evidence, embedding='+semantic,async t=>{
  const h=scene(t,{semantic})
  const a={id:'public-a',text:'海边的旧灯塔',source:'owner-public-approved',publicApproved:true,visibility:'public'}
  h.memories.push(a,{...a,id:'public-b',text:'沙漠星辰'},{id:'private',text:'旧灯塔旁的私人笔记',visibility:'private-session'})
  for(const [kind,uid] of [['dm','22'],['comment','33']]){
   const c=await h.message(kind,uid,'旧灯塔',t0+1)
   assert.match(c.memoryContext,/海边的旧灯塔/);assert.doesNotMatch(c.memoryContext,/私人笔记|沙漠星辰/)
   h.memories[1].text+='新';assert.equal(c.validateRecall(),true)
   a.text='山边的新灯塔';assert.equal(c.validateRecall(),false)
   const next=await h.message(kind,uid,'新灯塔',t0+1)
   assert.match(next.memoryContext,/山边的新灯塔/);assert.doesNotMatch(next.memoryContext,/海边的旧灯塔/)
   a.publicApproved=false;assert.equal(next.validateRecall(),false)
   assert.doesNotMatch((await h.message(kind,uid,'新灯塔',t0+1)).memoryContext,/山边的新灯塔/)
   a.publicApproved=true;a.text='海边的旧灯塔'
  }
 })
}
test('public receipt is checked after another provider waits, before return',async t=>{
 let h
 h=scene(t,{afterRead:()=>h.at(t0+300*day)})
 const result=await h.message('comment','22',marker,t0+1,{intent:'topic_recall',kinds:['watch']})
 assert.equal(result.memoryContext,'');assert.ok(result.loadErrors.includes('memory-changed'))
})
test('same-work context keeps the relevant seed and reads in observation order across restart',async t=>{
 const h=scene(t);h.at(t0+day);h.watch('second',bv,'石阶旁的小猫');h.restart()
 const main=await h.r.localContextAsync(bv,'chat',{withReceipt:true}),owner=await h.search()
 for(const text of [main.text,owner.items[0].summary]){
  assert.match(text,/石阶上的白纸船.*石阶旁的小猫/);assert.match(text,/2026-11-18.*2026-11-19/)
 }
 assert.equal(main.validateRecall(),true);assert.equal(owner.validateRecall(),true)
 assert.ok(owner.items[0].summary.length<=290)
 h.at(t0+2*day);assert.equal(h.focus().ok,true)
 assert.equal(main.validateRecall(),false);assert.equal(owner.validateRecall(),false)
})
test('only actual observations are described, with separate scene and revisit clocks',async t=>{
 const h=scene(t);h.at(t0+day);h.focus()
 for(const [kind,uid] of [['dm','11'],['dm','22'],['comment','11'],['comment','22']]){
  const earlier=await h.message(kind,uid,later,t0+day)
  assert.doesNotMatch(earlier.memoryContext,new RegExp(later))
  const now=await h.message(kind,uid,later,t0+day+1)
  assert.match(now.memoryContext,/2026-11-18 UTC 低清预览.*补看 2026-11-19 UTC 解码采样.*绿色玻璃风铃/)
  assert.doesNotMatch(now.memoryContext,/focus:|e-[0-9a-f]{18}|historicalFeeling|memoryId/)
  assert.equal(now.validateRecall(),true)
 }
})
test('old attachments use the last matching focus only, without silently redating earlier revisions',async t=>{
 const h=scene(t);h.at(t0+day);h.focus()
 h.at(t0+day*2);h.focus(changed,'c')
 const path=join(h.dir,'life-memory','details','v1',tag,h.id+'.json')
 const data=JSON.parse(readFileSync(path,'utf8'))
 for(const f of data.fragments)delete f.observedAt
 const original=JSON.stringify(data)
 writeFileSync(path,original)
 h.restart()
 const all=h.detail()
 assert.deepEqual(all.fragments.map(f=>f.observedAt),[null,t0+day*2])
 assert.equal(all.validateRecall(),true)
 assert.equal(h.detail({beforeAt:t0+day*2}).ok,false)
 const limited=h.detail({beforeAt:t0+day*2+1})
 assert.deepEqual(limited.fragments.map(f=>f.content),[data.fragments[1].content])
 assert.equal(readFileSync(path,'utf8'),original)
})
test('cutoff is applied before pagination and must remain the same on continuation',async t=>{
 const h=scene(t)
 for(const [i,k] of ['b','c','d'].entries()){h.at(t0+(i+1)*day);assert.equal(h.focus('风铃'+k,k).ok,true)}
 const beforeAt=t0+3*day
 const first=h.detail({beforeAt,maxFragments:1})
 assert.equal(first.totalFragments,2);assert.equal(first.hasMore,true)
 const next=h.detail({beforeAt,maxFragments:1,cursor:first.nextCursor})
 assert.equal(next.fragments[0].observedAt,t0+2*day);assert.equal(next.hasMore,false)
 assert.equal(h.detail({maxFragments:1,cursor:first.nextCursor}).reason,'invalid-detail-cursor')
})
for(const phase of ['model','dispatch'])test('real public comment path rechecks corrected knowledge at '+phase,async t=>{
 const h=scene(t),fact={id:'p1',source:'owner-public-approved',visibility:'public',publicApproved:true,text:'潮汐馆有紫色玻璃窗'}
 h.memories.push(fact)
 const reply=extra=>JSON.stringify({items:[{id:'0',action:'reply',reply:'我记得那扇紫色玻璃窗。',todoDisposition:'none',futureReadCommitment:false,mood:'neutral',intensity:0,...extra}]})
 let calls=0
 const batch=createInteractionBatcher({requireVoluntaryReads:true,delayMs:0,logger:{warn(){},info(){}},getPersona:()=> '同一角色',
  captureReadScope:()=>()=>true,prepareContexts:(rows,opts)=>h.a.batch(rows,opts),
  loadRequestedContexts:(rows,requestedByIndex)=>h.a.batch(rows,{mode:'compact',requestedByIndex}),invoke:async prompt=>{
   if(++calls===1){assert.ok(!prompt.includes(fact.text));return reply({action:'skip',reply:'',contextRequests:['memory'],recallQueries:['潮汐馆']})}
   assert.ok(prompt.includes(fact.text));if(phase==='model')fact.publicApproved=false
   return reply({})
  }})
 t.after(()=>batch.stop())
 const task=batch.generate({kind:'comment',uid:'33',role:'stranger',trigger:'incoming',rpid:'4199',bvid:bv,text:'还记得潮汐馆吗',socialAutonomy:true,threadKey:'comment:4199'})
 if(phase==='model')await assert.rejects(task)
 else{
  const result=await task
  assert.equal(result.validateRevisit(),true)
  fact.text='潮汐馆有橙色玻璃窗'
  assert.equal(result.validateRevisit(),false)
 }
 assert.equal(calls,2)
})
