import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {createLifeSkillLearning} from '../lib/life-skill-learning.mjs'
import {runHostModelText,createPauseableHostModelWork} from '../lib/host-model-call.mjs'

const scope='a'.repeat(16),live=()=>true
function fixture(t){
 const stateDir=mkdtempSync(join(tmpdir(),'cognition-source-'))
 t.after(()=>rmSync(stateDir,{recursive:true,force:true}))
 const open=()=>createLifeSkillLearning({stateDir,now:()=>Date.UTC(2026,10,3)})
 assert.ok(open().manage(scope,{op:'studyPermission',key:'enabled',enabled:true,revision:0},live).ok)
 const book=open(),manage=body=>book.manage(scope,{...body,revision:book.inspect(scope).revision},live)
 return {book,manage,open,create:()=>book.offerStudyStart(scope).save({title:'木刻练习',goal:'辨认木纹方向',note:'试了一道线',next:'换个方向',method:'沿纹理刻线'},live)}
}
test('同一展示文本下实际课题更新使旧技能回忆失效，无关项目更新不影响',t=>{
 const {book,manage,create,open}=fixture(t)
 const {id}=create()
 assert.ok(id)
 const old=book.skillRecall(scope,'木刻练习',live,{owner:true})
 assert.equal(old.validateRecall(),true)
 const other=manage({op:'suggest',title:'观察云层',goal:'看看不同云形'})
 assert.ok(other.ok);assert.equal(old.validateRecall(),true)
 assert.ok(manage({op:'guide',id,term:'',guidance:'先保留原作品，另做对照'}).ok)
 const fresh=open().skillRecall(scope,'木刻练习',live,{owner:true})
 assert.deepEqual(fresh,old,'截短展示文字并没有改变')
 assert.equal(old.validateRecall(),false)
 assert.equal(fresh.validateRecall(),true)
})
test('撤销再开启工作台授权不能复活原技能和角色回忆',t=>{
 const {book,manage,create}=fixture(t);assert.ok(create().ok)
 assert.ok(manage({op:'suggest',title:'人物资料',goal:'辨认设定',reference:{label:'岚鸟',features:'青色发带'}}).ok)
 const skills=book.skillRecall(scope,'木刻练习',live,{owner:true})
 const roles=book.characterRecall(scope,'岚鸟',live)
 assert.equal(skills.validateRecall(),true);assert.equal(roles.validateRecall(),true)
 for(const enabled of [false,true])assert.ok(manage({op:'studyPermission',key:'enabled',enabled}).ok)
 assert.deepEqual(book.skillRecall(scope,'木刻练习',live,{owner:true}),skills)
 assert.deepEqual(book.characterRecall(scope,'岚鸟',live),roles)
 assert.equal(skills.validateRecall(),false);assert.equal(roles.validateRecall(),false)
})
test('角色资料的同文修订、场景候选和未受影响资料独立核验',t=>{
 const {book,manage}=fixture(t)
 const {id}=manage({op:'suggest',title:'人物资料',goal:'辨认设定',reference:{label:'岚鸟',features:'青色发带'}})
 assert.ok(id)
 const role=book.characterRecall(scope,'岚鸟',live)
 const scene=book.sceneRecall(scope,[{source:'原画面',note:'岚鸟戴青色发带'}],live)
 assert.ok(scene.rows.length);assert.equal(scene.isCurrent(),true)
 assert.ok(manage({op:'suggest',title:'风景练习',goal:'对照光照'}).ok)
 assert.equal(role.validateRecall(),true);assert.equal(scene.isCurrent(),true)
 assert.ok(manage({op:'guide',id,term:'',guidance:'改用另一种研究方式'}).ok)
 assert.deepEqual(book.characterRecall(scope,'岚鸟',live),role)
 assert.equal(role.validateRecall(),false);assert.equal(scene.isCurrent(),false)
})
const route={provider:'fixture',model:'fixture'}
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms))
test('宿主超时包括能力查询，不再派发已经超时的模型流',async()=>{
 let dispatched=0
 const llm={async listProviders(){await wait(1100);return [{id:'fixture'}]},async *stream(){dispatched++;yield {type:'text-delta',text:'late'};yield {type:'finish',reason:{kind:'stop'}}}}
 await assert.rejects(runHostModelText({llm,custom:route,prompt:'fixture',timeoutMs:1000}),/超时/)
 assert.equal(dispatched,0)
})
test('模型忽略超时后只在流实际退出时释放，不继续消费迟到片段',async()=>{
 let tail=false,closed=false,aborted=false
 const work=createPauseableHostModelWork()
 const llm={async *stream(req){try{
   await wait(1100);aborted=req.signal.aborted
   assert.equal(work.activeCount(),1)
   yield {type:'text-delta',text:'late'}
   tail=true
   yield {type:'finish',reason:{kind:'stop'}}
 }finally{closed=true}}}
 await assert.rejects(work.run(signal=>runHostModelText({llm,custom:route,prompt:'fixture',timeoutMs:1000,signal})),/超时/)
 assert.equal(aborted,true);assert.equal(tail,false);assert.equal(closed,true);assert.equal(work.activeCount(),0)
})
test('模型完成标记不代替返回时的当前授权核验',async()=>{
 let current=true,usage=0,closed=false
 const llm={async *stream(){try{yield {type:'text-delta',text:'late'};yield {type:'finish',reason:{kind:'stop'},usage:{inputTokens:1}}}finally{current=false;closed=true}}}
 await assert.rejects(runHostModelText({llm,custom:route,prompt:'fixture',checkCurrent:()=>{if(!current)throw Error('revoked')},onUsage:()=>usage++}),/revoked/)
 assert.equal(usage,1);assert.equal(closed,true)
})

test('主人与独处从已关联想法找回同一课题，更正和释放不覆盖原作、不进入公开方法',async t=>{
 const {mkdtempSync,rmSync,readFileSync}=await import('node:fs')
 const {createLifeOpportunities,retainedThoughtReference}=await import('../lib/life-opportunities.mjs')
 const stateDir=mkdtempSync(join(tmpdir(),'idea-recall-'))
 t.after(()=>rmSync(stateDir,{recursive:true,force:true}))
 let at=Date.UTC(2026,10,3),tag='b'.repeat(16)
 const ledger=createLifeOpportunities({stateDir,getAccountTag:()=>tag,getThoughtScope:()=>tag,getThoughtReadScope:()=>tag,getCredential:()=>null,now:()=>at})
 const book=createLifeSkillLearning({stateDir,now:()=>at})
 assert.ok(book.manage(scope,{op:'studyPermission',key:'autonomy',enabled:true,revision:0},live).ok)
 const edit=(updates,offered=ledger.retainedThoughts(tag))=>ledger.updateThoughts({accountTag:tag,offered,updates,isCurrent:live})
 const initial='想做关于海边风声的纪念'
 assert.ok(edit([{op:'retain',text:initial}]).ok)
 const [thought]=ledger.retainedThoughts(tag)
 const ref=retainedThoughtReference(tag,thought.id)
 const created=book.manage(scope,{op:'ideaToSkill',revision:book.inspect(scope).revision,title:'文字试作',goal:'尝试段落节奏',ideaRef:ref},live,null,r=>r===ref)
 assert.ok(created.ok)
 assert.ok((await book.offer(scope).study({kind:'study',id:created.id,note:'试写一段',method:'先写后读',review:'节奏有些紧',next:'换一个段落',work:{name:'原稿',body:'沿着石滩慢慢走'}},live)).ok)
 // Read the actual production join (not a second thought grant).
 const source=readFileSync(new URL('../index.js',import.meta.url),'utf8')
 const key='  const studyRecallIdeas='
 const helper=new Function('lifeOpportunities','retainedThoughtReference',source.slice(source.indexOf(key),source.indexOf('  longTermMemory = createLongTermMemory({',source.indexOf(key)))+'\nreturn studyRecallIdeas')(ledger,retainedThoughtReference)
 const origin=tag,getIdeas=()=>helper(origin,false,()=>tag===origin)
 const read=(query,opts)=>book.skillRecall(scope,query,live,{getIdeas,...opts})
 const owner=read(initial,{owner:true}),inner=read(initial)
 assert.equal(owner[0].summary,inner[0].summary)
 assert.match(owner[0].summary,/原稿.*先写后读.*当前保留的关联想法（非当时原文）.*海边风声/)
 assert.doesNotMatch(JSON.stringify(owner),new RegExp(ref))
 assert.equal(owner.validateRecall(),true)
 assert.ok(edit([{op:'retain',text:'想再去观察云层'}]).ok);assert.equal(inner.validateRecall(),true)
 at+=86400000
 assert.ok(edit([{op:'revise',id:thought.id,text:'想做关于林间雨声的纪念'}]).ok)
 assert.equal(owner.validateRecall(),false);assert.equal(inner.validateRecall(),false)
 const revised=read('林间雨声')
 assert.match(revised[0].summary,/林间雨声/)
 assert.doesNotMatch(JSON.stringify(revised),/海边风声/)
 assert.ok(edit([{op:'release',id:thought.id}]).ok)
 assert.equal(revised.validateRecall(),false)
 const final=read('文字试作')
 assert.match(final[0].summary,/原稿/);assert.doesNotMatch(final[0].summary,/林间雨声|海边风声/)
 assert.equal(book.inspect(scope).study.projects.find(p=>p.id===created.id).artifact.version,1)
 assert.ok(book.manage(scope,{op:'shareMethod',id:created.id,enabled:true,revision:book.inspect(scope).revision},live).ok)
 const publicRows=read('先写后读',{publicOnly:true,channel:'comment',getIdeas:()=>{throw Error('public attempted private read')}})
 assert.deepEqual(publicRows,['先写后读'])
 assert.equal(publicRows.validateRecall(),true)
 for(const enabled of [false,true])assert.ok(book.manage(scope,{op:'studyPermission',key:'enabled',enabled,revision:book.inspect(scope).revision},live).ok)
 assert.equal(publicRows.validateRecall(),false)
 tag='c'.repeat(16)
 assert.deepEqual(getIdeas(),[])
 assert.deepEqual(helper(tag,false,live),[])
})
