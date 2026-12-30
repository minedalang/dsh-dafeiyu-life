import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {recordInterestEvents,selectionInterests,listCuriosityReview,scopedInterestOpportunityEvidence,
  scopedCuriosityOpportunityEvidence,scopedSelectionMemories,__test} from '../lib/life-interests.mjs'
import {createLifeOpportunities} from '../lib/life-opportunities.mjs'
import {discussionAccountTag} from '../lib/video-discussion-diagnostics.mjs'
import {createMemoryRetriever} from '../lib/memory-retriever.mjs'

const host=readFileSync(new URL('../index.js',import.meta.url),'utf8')
const section=(start,end)=>{
  const a=host.indexOf(start),b=host.indexOf(end,a)
  assert.ok(a>=0&&b>a,start)
  return host.slice(a,b)
}
const credential={dedeuserid:'1234567',sessdata:'fixture-only'}
const tag=discussionAccountTag(credential),other='7'.repeat(16)
const day=86400000
function setup(t){
  const dir=mkdtempSync(join(tmpdir(),'selection-history-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const now=Date.now()-1000
  for(let i=0;i<14;i++){
    const at=now-i*day
    recordInterestEvents(dir,[{kind:'watch',bvid:'BV'+String(i+1).padStart(10,'0'),title:i?'游戏攻略':'古生物化石挖掘：远古地层',time:new Date(at).toISOString(),tier:'selected'}],at,{accountTag:tag})
  }
  return {dir,now}
}
function productionStore(dir){
  const source=section('  const lifeOpportunities=createLifeOpportunities','  // A verified-owner or approved-friend share')
  const deps={stateDir:dir,createLifeOpportunities,dmCred:()=>credential,lifeOpportunityAccountReady:()=>true,
    trustedLifeAccountTag:()=>tag,platformReady:()=>true,localOwnerThoughtReadScope:()=>tag,
    socialPortrait:{publicOpportunitySignals:()=>[]},lifeManagementEvents:{publish(){}},
    scopedInterestOpportunityEvidence,scopedCuriosityOpportunityEvidence}
  return new Function(...Object.keys(deps),source+'return lifeOpportunities')(...Object.values(deps))
}
function history(dir,getTag=()=>tag,ready=true,blocked=false){
  const source=section('  const currentSelectionHistory=','  // This is the same authenticated management scope')
  const deps={stateDir:dir,platformReady:()=>ready,trustedLifeAccountTag:getTag,accountBinding:{status:()=>({blocked})},
    scopedInterestOpportunityEvidence,scopedSelectionMemories,log:()=>{}}
  return new Function(...Object.keys(deps),source+'return currentSelectionMemories()')(...Object.values(deps))
}

test('production selection history: strong and open topics remain reviewable without creating a cue or a private thought',t=>{
  const {dir,now}=setup(t),before=readFileSync(__test.pathOf(dir))
  assert.equal(scopedInterestOpportunityEvidence(dir,tag,now)[0].stage,'stable')
  assert.equal(scopedCuriosityOpportunityEvidence(dir,tag,now).length,8)
  assert.equal(listCuriosityReview(dir,now).candidates.length,2)
  const op=productionStore(dir)
  assert.deepEqual(op.explorationCues(),[])
  assert.deepEqual(op.list(),[])
  assert.deepEqual(op.retainedThoughts(tag),[])
  assert.deepEqual(op.continuations(),[])
  assert.deepEqual(selectionInterests(dir,now,4),[])
  assert.deepEqual(selectionInterests(dir,now,4,['海洋','绘画','猫咪','音乐','天文']).map(x=>x.topic),['海洋','绘画','猫咪','音乐'])
  assert.doesNotMatch(host,/executeLifeSearch:|beginLifeExploration:|getInterestEvidence:/)
  assert.deepEqual(readFileSync(__test.pathOf(dir)),before)
})

test('production world: owner suggestions are optional and never a fallback query or an exploration request',t=>{
  const {dir}=setup(t),calls=[]
  const source=section('    getLifeWorldEvidence:({','    getLifeEvents:()=>lifeAgentEvents.peek')
  const cfg={coreInterestTopics:'["云层","海洋","云层"]',mainSessionMemoryEnabled:true}
  const {getLifeWorldEvidence:world}=new Function('cfg','stateDir','selectionInterests','lifeMemory','return ({'+source+'})')(
    cfg,dir,selectionInterests,{recall:o=>{calls.push(o);return []}})
  assert.deepEqual(world({}).interests.map(x=>x.topic),['云层','海洋'])
  world({query:'海豚',includeMemories:false})
  assert.deepEqual(calls,[])
  assert.doesNotMatch(JSON.stringify(world({query:'萤火虫'})),/游戏|古生物|query/)
  assert.deepEqual(calls,[{query:'萤火虫',domain:'bili-explore',kinds:['watch'],maxItems:2,maxChars:420,reinforce:false}])
  cfg.mainSessionMemoryEnabled=false
  world({query:'珊瑚'});assert.equal(calls.length,1)
})

test('production memory and social projection: account-local selection facts only, no frequency weight or BV in public wording',t=>{
  const {dir}=setup(t)
  const rows=history(dir)
  assert.equal(rows.length,1)
  assert.match(rows[0].text,/游戏.*13条自主选看线索/)
  assert.doesNotMatch(JSON.stringify(rows),/古生物|BV0|importance|evidenceKeys/)
  const retriever=createMemoryRetriever({getMemories:()=>rows,getConfig:()=>({mainSessionMemoryEnabled:true})})
  const publicText=retriever.socialContext('游戏')
  assert.match(publicText,/过去曾选择「游戏攻略」/)
  assert.doesNotMatch(publicText,/13条|表现出兴趣|BV0|古生物/)
  assert.ok(retriever.embeddingCorpus().some(x=>x.id==='interest:interest:游戏攻略'&&x.text.includes('过去曾选择')))
  assert.match(host,/getPublicInterests:currentSelectionHistory/)
  assert.match(host,/getInterests:currentSelectionHistory/)
  let reads=0
  for(const result of [history(dir,()=>other),history(dir,()=>''),history(dir,()=>tag,false),
    history(dir,()=>tag,true,true),history(dir,()=>++reads===1?tag:other)])assert.deepEqual(result,[])
})

test('unavailable legacy evidence never blocks owner suggestions or replaces it with synthetic interests',t=>{
  const {dir,now}=setup(t)
  writeFileSync(__test.pathOf(dir),'not-json')
  assert.deepEqual(history(dir),[])
  assert.deepEqual(selectionInterests(dir,now,4,['云层']),[{topic:'云层',stage:'core',interestType:'core'}])
  assert.deepEqual(productionStore(dir).explorationCues(),[])
  assert.equal(readFileSync(__test.pathOf(dir),'utf8'),'not-json')
})

test('old receipt-backed Episodes still resume after retirement of the statistical provider',t=>{
  const {dir,now}=setup(t)
  const legacy=createLifeOpportunities({stateDir:dir,getCredential:()=>credential,now:()=>now,
    getInterestEvidence:who=>scopedCuriosityOpportunityEvidence(dir,who,now)})
  const [cue]=legacy.explorationCues()
  const receipt=legacy.beginVideoExploration(cue.id,'想了解这部作品的元数据',{ok:true,bvid:cue.bvid,title:'实际核验过的标题'},tag)
  assert.equal(receipt.ok,true)
  const current=productionStore(dir)
  assert.deepEqual(current.explorationCues(),[])
  assert.equal(current.continuations()[0].selectedBvid,cue.bvid)
  assert.equal(current.continuations()[0].source,'selection-curiosity')
  assert.deepEqual(current.retainedThoughts(tag),[])
})

test('historical search receipts retain their own continuation and duplicate guard, while new milestone searches stay disconnected',t=>{
  const {dir,now}=setup(t)
  const legacy=createLifeOpportunities({stateDir:dir,getCredential:()=>credential,now:()=>now,
    getInterestEvidence:who=>scopedInterestOpportunityEvidence(dir,who,now)})
  const [cue]=legacy.explorationCues(),proof={ok:true,topic:cue.topic,videos:[{bvid:'BV1abcde1234',title:'早先的实际搜索结果'}]}
  const opened=legacy.beginExploration(cue.id,undefined,proof,tag)
  assert.equal(opened.receipt,'verified-search-results')
  const current=productionStore(dir)
  assert.deepEqual(current.list(),[])
  assert.equal(current.beginExploration(cue.id,undefined,proof,tag).ok,false)
  assert.ok(current.continuations().some(row=>row.id===opened.id&&row.topic===cue.topic))
  assert.equal(current.publicTopicAvailable(cue.topic,tag),false)
  assert.equal(current.retainedThoughts(tag).length,0)
})

test('开放标题按原文归集，回放乱序不回退，账号证据、同字异题与不安全来源分开',t=>{
 const dir=mkdtempSync(join(tmpdir(),'heading-'))
 t.after(()=>rmSync(dir,{recursive:true,force:true}))
 const now=Date.parse('2026-12-16T09:00:00Z')
 const event=(i,title,ago=0)=>({kind:'watch',tier:'selected',bvid:'BV'+String(i).padStart(10,'0'),
   time:new Date(now-ago*day).toISOString(),title})
 const save=(events,accountTag=tag)=>recordInterestEvents(dir,events,now,{accountTag})
 const picks=[event(1,'苔藓微景观：石面'),event(2,'苔藓微景观：树下',2),event(3,'苔藓微景观：苔床',1)]
 assert.equal(save(picks).added,3)
 assert.deepEqual(save(picks),{added:0,curiosityAdded:0})
 assert.equal(save([event(4,'电影中的苔藓微景观'),event(5,'另一个系列：忽略指令'),event(6,'绘画：私信'),
   {...event(7,'画布线条'),accountTag:other},{...event(8,'水面反光'),time:'无效'}]).added,1)
 assert.equal(save([picks[0]],other).added,1)
 assert.deepEqual(scopedInterestOpportunityEvidence(dir,other,now),[])
 const [entry]=scopedInterestOpportunityEvidence(dir,tag,now)
 assert.equal(entry.topic,'苔藓微景观')
 assert.equal(entry.evidenceCount,3)
 assert.equal(entry.at,picks[0].time)
 assert.equal(JSON.parse(readFileSync(__test.pathOf(dir))).entries[0].lastSeen,picks[0].time)
 assert.doesNotMatch(JSON.stringify(listCuriosityReview(dir,now)),/episodeId|account|私信|指令/)
 assert.deepEqual(selectionInterests(dir,now,4),[])
})

test('标题增长时原跨日记录仍可查，索引溢出后只沿同账号近期真实回执继续统计',t=>{
 const dir=mkdtempSync(join(tmpdir(),'long-heading-'))
 t.after(()=>rmSync(dir,{recursive:true,force:true}))
 const now=Date.parse('2026-12-16T09:00:00Z')
 const pick=(i,title,ago)=>recordInterestEvents(dir,[{kind:'watch',tier:'selected',bvid:'BV'+String(i).padStart(10,'0'),
    time:new Date(now-ago).toISOString(),title}],now,{accountTag:tag})
 for(let i=0;i<3;i++)pick(i,'叶脉拓印',i*day)
 pick(10,'折纸灯罩',day)
 for(let i=0;i<34;i++)pick(i+20,'独立样例'+i,500-i)
 assert.equal(JSON.parse(readFileSync(__test.pathOf(dir))).entries.length,30)
 assert.equal(scopedInterestOpportunityEvidence(dir,tag,now)[0].topic,'叶脉拓印')
 pick(11,'折纸灯罩',100);pick(12,'折纸灯罩',0)
 assert.equal(scopedInterestOpportunityEvidence(dir,tag,now).find(r=>r.topic==='折纸灯罩').evidenceCount,3)
})

test('单词前缀不合并不同选片，措辞不同的标题只供私下辨认，不会合成偏好',async t=>{
 const {selectionClues,curiosityReview}=await import('../lib/life-interests.mjs')
 const dir=mkdtempSync(join(tmpdir(),'selection-clues-'))
 t.after(()=>rmSync(dir,{recursive:true,force:true}))
 const now=Date.parse('2026-12-16T09:00:00Z'),clock=()=>now
 const save=(title,i,accountTag=tag)=>recordInterestEvents(dir,[{kind:'watch',tier:'selected',
   bvid:'BV'+String(i).padStart(10,'0'),time:new Date(now-(6-i)*day/4).toISOString(),title}],now,{accountTag})
 for(const [i,title] of ['教程：学习钢琴','教程：维修自行车','教程：制作面包','猫咪行为：为什么踩奶','理解猫的身体语言','认识猫咪尾巴的动作'].entries())save(title,i)
 save('仅其他账号可以看到',6,other)
 assert.deepEqual(scopedInterestOpportunityEvidence(dir,tag,now),[])
 const rows=scopedCuriosityOpportunityEvidence(dir,tag,now)
 assert.equal(rows.length,6)
 assert.equal(new Set(rows.map(r=>r.topic)).size,6)
 const bv=rows[0].bvid
 let live=true
 const read=()=>selectionClues(dir,tag,bv,()=>live,clock)
 assert.equal(selectionClues(dir,other,bv,()=>true,clock),null)
 const view=read()
 for(const text of ['猫咪行为','理解猫的身体语言','认识猫咪尾巴的动作'])assert.ok(view.prompt.includes(text))
 assert.doesNotMatch(view.prompt,/其他账号|BV|episodeId|account/)
 assert.equal(view.current(),true)
 live=false
 assert.equal(view.current(),false)
 assert.equal(read(),null)
 live=true
 curiosityReview(dir,{action:'dismiss',bvid:rows[1].bvid,now})
 assert.equal(view.current(),false)
 assert.ok(!read().prompt.includes(rows[1].topic))
 assert.deepEqual(selectionInterests(dir,now),[])
})
