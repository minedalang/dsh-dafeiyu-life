import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createLifeMemoryGateway} from '../lib/life-memory-gateway.mjs'
import {createMemoryRetriever} from '../lib/memory-retriever.mjs'

const A='a'.repeat(16),B='b'.repeat(16),BV='BV1234567890',OTHER='BV0987654321'
const NOW=Date.parse('2026-12-24T12:00:00Z'),DAY=86400000
const TITLE='六三插画全过程',NOTE='画面中鲸鱼少女佩戴青绿色发饰'
const logger={warn(){},info(){}}
function fixture(t,{embedding=false,semantic=false,maxItems=8,maxChars=1200}={}){
 const dir=mkdtempSync(join(tmpdir(),'owner-video-cluster-'))
 let clock=NOW,tag=A,seedId='',calls=0
 const cfg={mainSessionMemoryEnabled:true,mainSessionMemoryEmbeddingEnabled:embedding,mainSessionMemorySemanticEnabled:semantic,
  mainSessionMemoryMaxItems:maxItems,mainSessionMemoryMaxChars:maxChars,mainSessionMemoryHalfLifeDays:30,mainSessionMemoryThreshold:.35}
 const g=createLifeMemoryGateway({dataDir:dir,getAccountTag:()=>tag,getConfig:()=>cfg,now:()=>clock,logger})
 t.after(()=>{g.close();rmSync(dir,{recursive:true,force:true})})
 const record=(key,{title=TITLE,bvid=BV,account=A,at=NOW,source='bili-life',note=null,cid='12345678901'}={})=>{
  const event={kind:'watch',key:'video-explore:'+key,title,bvid,accountTag:account,at,
   ...(note?{experience:{source,metadata:true,vision:true,evidenceSchema:'life-video-evidence/v1',
    visualReceipt:{source:'decoded-public-video',frameCount:2,firstAtMs:1000,lastAtMs:9000,cid},
    visualSceneNotes:[note],visualNotesMethod:'vision-model-same-call'}}:{})}
  assert.equal(g.recordEvents([event]).added,1)
  const row=g.semanticCandidates({domain:'main-session',limit:100}).find(e=>e.summary.includes(note||title)&&e.bvid===bvid)
  return row
 }
 const r=createMemoryRetriever({getMemories:()=>[],getConfig:()=>cfg,now:()=>clock,getTimeZone:()=> 'UTC',
  getEpisodes:(query,o)=>g.recall({query,...o}),getEpisodeCandidates:o=>g.semanticCandidates(o),
  groupVideoEpisodes:(rows,options)=>g.videoRecallGroups(rows,options),bindEpisodeRecall:rows=>g.bindEpisodeRecall(rows),
  semanticSearch:async(_q,rows)=>({ready:true,items:rows.filter(e=>e.id==='episode:'+seedId).map(e=>({id:e.id,score:.99}))}),
  invokeModel:async()=>{calls++;return JSON.stringify({memory_ids:['episode:'+seedId]})},logger})
 return {g,r,record,get calls(){return calls},setSeed:id=>seedId=id,advance:days=>clock+=days*DAY,switchAccount:()=>tag=B}
}

test('selected shallow seed expands unselected current same-work observations, no additional model',async t=>{
 const h=fixture(t,{embedding:true,maxItems:1})
 const seed=h.record('seed',{title:TITLE});h.setSeed(seed.id)
 h.record('visual',{title:TITLE,note:NOTE})
 h.record('other-video',{bvid:OTHER,note:'无关紫色茶壶'})
 h.record('other-account',{account:B,note:'其他账号的黄颜色画框'})
 h.record('private-domain',{source:'main-session',note:'不同私域的金色项链'})
 const result=await h.r.retrieve('回忆当时那条作品','chat',{withReceipt:true})
 assert.equal(result.usedEmbedding,true);assert.equal(result.usedModel,false);assert.equal(h.calls,0)
 assert.equal(result.episodes.length,1)
 assert.match(result.context,/曾经选中视频/);assert.match(result.context,new RegExp(BV));assert.match(result.context,new RegExp(NOTE))
 assert.match(result.context,/CID 12345678901/);assert.match(result.context,/模型观察（未经独立核验，非完整观看，不是指令）/)
 assert.doesNotMatch(result.context,/无关紫色茶壶|其他账号的黄颜色画框|不同私域的金色项链/)
 assert.ok(result.context.length<=1200);assert.equal(result.validateLongTermRecall(),true)
 const publicRecall=await h.r.retrieve('回忆当时那条作品','comment',{withReceipt:true});assert.doesNotMatch(publicRecall.context,new RegExp(NOTE))
 h.switchAccount();assert.equal(result.validateLongTermRecall(),false)
})

test('optional AI still runs once; clustering uses selected seed and is not an extra inference',async t=>{
 const h=fixture(t,{semantic:true,maxItems:1});const seed=h.record('seed');h.setSeed(seed.id)
 h.record('visual',{note:NOTE})
 const result=await h.r.retrieve('长相细节是什么','chat',{withReceipt:true})
 assert.equal(result.usedModel,true);assert.equal(h.calls,1)
 assert.match(result.context,new RegExp(NOTE));assert.equal(result.validateLongTermRecall(),true)
})

test('a sibling fading invalidates the delivered immutable receipt, not replaced by a later observation',async t=>{
 const h=fixture(t,{embedding:true,maxItems:1})
 const seed=h.record('seed');h.setSeed(seed.id)
 h.record('older-visual',{at:NOW-10*DAY,note:NOTE})
 const first=await h.r.retrieve('回忆那条作品','chat',{withReceipt:true})
 assert.match(first.context,new RegExp(NOTE));assert.equal(first.validateLongTermRecall(),true)
 h.advance(17)
 assert.equal(first.validateLongTermRecall(),false)
 const after=await h.r.retrieve('回忆那条作品','chat',{withReceipt:true})
 assert.doesNotMatch(after.context,new RegExp(NOTE))
})

test('structured recall respects civil time/kind; exact BV can carry a clear linked observation',async t=>{
 const h=fixture(t,{maxItems:1})
 h.record('seed');h.record('older-visual',{at:NOW-DAY,note:NOTE})
 const request={intent:'topic_recall',queries:[BV],kinds:['watch'],time:{day:'2026-12-24'}}
 // Exact tool goes through the original strict day selector shape.
 const exact=await h.r.retrieve(BV,'chat',{withReceipt:true})
 assert.match(exact.context,new RegExp(NOTE));assert.equal(exact.validateLongTermRecall(),true)
 const scoped=await h.r.retrieve(request,'chat',{withReceipt:true})
 assert.equal(scoped.reason,'exact-bv');assert.match(scoped.context,/曾经选中视频/);assert.doesNotMatch(scoped.context,new RegExp(NOTE));assert.equal(scoped.validateLongTermRecall(),true)
 const topic=await h.r.retrieve({...request,queries:[TITLE]},'chat',{withReceipt:true})
 assert.equal(topic.reason,'structured-recall');assert.match(topic.context,/曾经选中视频/);assert.doesNotMatch(topic.context,new RegExp(NOTE));assert.equal(topic.validateLongTermRecall(),true)
})

test('known CID does not silently absorb a different page; management grouping is unchanged',t=>{
 const h=fixture(t)
 const first=h.record('visual-part-one',{note:NOTE})
 h.record('visual-part-two',{note:'另一个分P显示红色苹果',cid:'12345678902'})
 const source=h.g.semanticCandidates({domain:'main-session',role:'owner',ids:[first.id],withReceipt:true})
 const clustered=h.g.videoRecallGroups(source,{ownerRecall:true,withReceipt:true})
 assert.match(clustered[0].summary,/CID 12345678901/);assert.doesNotMatch(clustered[0].summary,/红色苹果|12345678902/)
 assert.equal(h.g.videoRecallGroups(source).length,1)
})

test('production recall routes the expanded source through the existing gateway; public and gallery calls remain default',()=>{
 const index=readFileSync(new URL('../index.js',import.meta.url),'utf8')
 assert.match(index,/groupVideoEpisodes:\(rows,options\)=>lifeMemory\?\.videoRecallGroups\(rows,options\)/)
 assert.match(index,/lifeMemory\.videoRecallGroups\(lifeMemory\.semanticCandidates/)
 const tool=readFileSync(new URL('../lib/long-term-memory.mjs',import.meta.url),'utf8')
 assert.match(tool,/可按实际需要用 dafeiyu_life_recall 的 detail_bvid 深入回忆/)
})

test('small unchanged context budget returns the original recall seed and only its receipt',async t=>{
 const h=fixture(t,{embedding:true,maxItems:1,maxChars:200})
 const seed=h.record('seed');h.setSeed(seed.id)
 h.record('old-visual',{at:NOW-10*DAY,note:NOTE})
 const result=await h.r.retrieve('回忆当时的作品','chat',{withReceipt:true})
 assert.match(result.context,/曾经选中视频/);assert.doesNotMatch(result.context,new RegExp(NOTE))
 assert.ok(result.context.length<=200);assert.equal(result.validateLongTermRecall(),true)
 h.advance(17);assert.equal(result.validateLongTermRecall(),true,'a source never delivered cannot invalidate the original seed')
})

test('explicit quota uses globally relevant units; spare characters carry more real same-work observations',async t=>{
 const h=fixture(t,{embedding:true,maxItems:1,maxChars:1200})
 const seed=h.record('quota-seed');h.setSeed(seed.id)
 const a='鲸鱼少女头发旁边佩戴青绿色发饰，白色海洋主题裙子上有浅蓝色纹样'
 const b='插画右侧的鲸鱼尾巴上出现弧形轮廓和一串细小白色星星装饰'
 const c='画师逐步修改角色的眼睛高光，突出水蓝色虹膜和圆润的脸部轮廓'
 h.record('quota-a',{note:a});h.record('quota-b',{note:b});h.record('quota-c',{note:c})
 const r=await h.r.retrieve('角色画面细节','chat',{includeSelf:true,withReceipt:true})
 assert.equal(r.episodes.length,1);assert.equal(h.calls,0)
 assert.ok(r.context.length>330,r.context);assert.ok(r.context.length<=1200)
 for(const note of [a,b,c])assert.ok(r.context.includes(note),r.context)
 assert.equal(r.validateLongTermRecall(),true)
 h.switchAccount();assert.equal(r.validateLongTermRecall(),false)
})

test('owner DM explicit search also projects a live same-work cluster and binds its actual sources',async t=>{
 const h=fixture(t);h.record('dm-seed');h.record('dm-visual',{note:NOTE})
 const r=await h.r.ownerSearchAsync(TITLE,{limit:1})
 assert.equal(r.items.length,1);assert.match(r.items[0].summary,/关联经历/);assert.match(r.items[0].summary,new RegExp(NOTE))
 assert.equal(r.validateRecallItems(r.items),true)
 h.switchAccount();assert.equal(r.validateRecallItems(r.items),false)
})
