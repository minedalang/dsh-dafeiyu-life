import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createLifeSkillLearning} from '../lib/life-skill-learning.mjs'
import {createStudyActivity} from '../lib/study-session-activity.mjs'
import {isPositiveStopReceipt} from '../lib/instance-shutdown.mjs'

const scope='a'.repeat(16),live=()=>true
function fixture(t){
  const stateDir=mkdtempSync(join(tmpdir(),'study-resume-'))
  t.after(()=>rmSync(stateDir,{recursive:true,force:true}))
  let at=Date.UTC(2026,10,1)
  const open=()=>createLifeSkillLearning({stateDir,now:()=>at})
  assert.ok(open().manage(scope,{op:'studyPermission',key:'enabled',enabled:true,revision:0},live).ok)
  const read=()=>open().inspect(scope)
  const manage=body=>open().manage(scope,{revision:read().revision,...body},live)
  const offer=()=>open().offer(scope,{studyOnly:true,existingOnly:true})
  const save=body=>open().offer(scope).study({kind:'study',...body},live)
  const start=title=>save({title,goal:'对照意象',learningTrack:'skill',method:'用物件衬托环境',note:'写了开头',next:'再写一段',
    work:{name:'短篇',body:'风过石阶'},check:{required:['雨']}})
  const window=thought=>open().offerStudyStart(scope,{context:{thought}}).window
  return {open,read,manage,offer,save,start,window,tomorrow:()=>{at+=86400000}}
}
const title='山谷练笔'
const cards=w=>JSON.parse(w.prompt.split('\n')[1])
const revised={note:'换一种景物',method:'先声后景',next:'再试一次',review:'这次写了声音',revise:true,work:{name:'短篇',base:1,body:'雨落石阶'}}
test('恢复旧稿不能继承其他版本的通过回执，复验不增加练习次数',async t=>{
  const {start,save,manage,read,offer,open}=fixture(t)
  const {id}=await start(title)
  assert.ok(id)
  assert.ok((await save({id,...revised})).ok)
  assert.equal(read().study.projects[0].learningStage.code,'checked')
  assert.ok(manage({op:'restoreWork',id,entry:1}).ok)
  const row=read().study.projects[0]
  assert.equal(row.artifact.version,3)
  assert.equal(row.learningStage.code,'retry')
  assert.equal(row.progress.attempts,2)
  assert.equal(row.step.textCheck.passed,true)
  assert.match(offer().reminder,/"checkPassed":false/)
  assert.match(open().skillRecall(scope,title,live)[0].summary,/第 3 版.*复核.*差异/)
  const history=open().studyHistory(scope,{id,revision:read().revision},live)
  assert.equal(history[0].activity.attempt,false)
  assert.equal(history[1].activity.outcome,'passed')
})
test('停止后迟到的学习工具结果不会再次关联取材',async()=>{
  const a=createStudyActivity(()=>0)
  let finish,linked=false
  const p=a.track({name:'bili_watch_video',current:live,identity:()=>scope,link:()=>{linked=true}},()=>new Promise(r=>{finish=r}))
  assert.equal(a.requestStopAll(),1)
  assert.equal(a.requestStopAll(),0)
  finish({ok:true})
  assert.equal((await p).ok,true)
  assert.equal(linked,false)
  assert.deepEqual(a.snapshot(scope),[])
  assert.equal(a.activeCount(),0)
})
test('只有停止请求或矛盾的回执不释放实例',()=>{
  for(const row of [{ok:true},{ok:true,requested:true,running:false},{ok:true,idle:true,active:1},{ok:true,stopped:true,executing:'unknown'}])
    assert.equal(isPositiveStopReceipt(row),false)
})

test('只轮换真实派发过的自选题，重启后可撤掉再看意愿，不能复活旧引用',async t=>{
 const {start,save,read,offer,manage}=fixture(t)
 const ids=[]
 for(const name of ['海岸速写','松林速写','湖边速写','山坡速写']){
   const {id}=await start(name)
   assert.ok((await save({id,shelve:true,revisit:true})).ok)
   ids.push(id)
 }
 const first=offer()
 assert.doesNotMatch(first.prompt,/海岸速写|风过石阶/)
 assert.equal((await save({id:ids[0],revisit:false})).ok,false)
 assert.equal(offer().prompt,first.prompt)
 first.recordWindow(live)
 assert.match(offer().prompt,/海岸速写/)
 const stale=offer()
 assert.equal((await save({id:ids[0],revisit:false,resume:true})).ok,false)
 const dismissed=await save({id:ids[0],revisit:false})
 assert.equal(dismissed.studyShelf,'dismissed')
 assert.equal((await stale.study({kind:'study',id:ids[0],resume:true},live)).reason,'revoked')
 const row=read().study.projects.find(r=>r.id===ids[0])
 assert.equal(row.artifact.version,1)
 assert.equal(row.progress.attempts,1)
 assert.equal(row.status,'shelved')
 assert.equal((await save({id:ids[0],resume:true})).ok,false)
 assert.ok(manage({op:'pause',id:ids[1]}).ok)
 assert.equal((await save({id:ids[1],resume:true})).ok,false)
 assert.ok((await save({id:ids[2],resume:true})).ok)
 assert.equal(read().study.projects[0].progress.attempts,1)
})
test('日常联想可跨日修稿、复测、放下和继续，旧稿和检查历史独立',async t=>{
 const {start,read,window,save,tomorrow,open}=fixture(t)
 const {id}=await start(title)
 const old=open().skillRecall(scope,title,live)
 tomorrow()
 const w=window(title),[c]=cards(w)
 assert.ok(w.prompt.length<=1000)
 assert.deepEqual(c.rules,{required:['雨']})
 assert.equal(c.checked.passed,false)
 assert.equal(c.original.body,'风过石阶')
 const result=await w.apply({ref:c.ref,...revised},live)
 assert.ok(result.ok)
 assert.deepEqual(result.studyCheck,{target:'work',passed:true,reused:false})
 assert.equal(result.studyProgress.crossDay,true)
 assert.equal(old.validateRecall(),false)
 const next=window(title)
 assert.equal(cards(next)[0].checked.version,2)
 assert.equal((await next.apply({ref:cards(next)[0].ref,shelve:true,revisit:true},live)).studyShelf,'later')
 assert.equal(window(title),undefined)
 assert.ok((await save({id,resume:true})).ok)
 const row=read().study.projects[0]
 assert.equal(row.progress.attempts,2)
 assert.equal(row.progress.revisions,1)
 assert.equal(row.artifact.version,2)
 assert.equal(row.artifact.body,'雨落石阶')
})
test('两题借用完整规则核对新稿，撤回来源后不冒认出处',async t=>{
 const {start,read,window,save,manage,open}=fixture(t)
 const source=await start(title)
 const dest=await save({title:'窗边写作',goal:'写雨声',learningTrack:'skill',note:'观察窗户',next:'听雨'})
 const w=window('窗边写作 山谷练笔'),list=cards(w)
 const from=list.find(c=>c.title===title),to=list.find(c=>c.title==='窗边写作')
 assert.ok(w.prompt.length<=1000)
 assert.ok(from.rules)
 const apply=()=>w.apply({ref:to.ref,note:'从窗户听雨',next:'改写',method:'听声音',review:'能联想到雨天',
   transferRef:from.ref,reuseCheck:true,work:{name:'窗户',body:'雨声很近'}},live)
 const result=await apply()
 assert.equal(result.ok,true)
 assert.deepEqual(result.studyCheck,{target:'work',passed:true,reused:true})
 assert.equal((await apply()).ok,false)
 const row=read().study.projects.find(r=>r.id===dest.id)
 assert.equal(row.step.transfer.id,source.id)
 const before=open().skillRecall(scope,'窗边写作',live)
 assert.match(before[0].summary,/山谷练笔/)
 assert.ok(manage({op:'pause',id:source.id}).ok)
 assert.equal(before.validateRecall(),false)
 const after=open().skillRecall(scope,'窗边写作',live)
 assert.doesNotMatch(after[0].summary,/山谷练笔/)
 assert.match(after[0].summary,/不可核对/)
})
test('超预算规则、隐藏原稿和无关引用均不能授权复测或覆盖',async t=>{
 const {read,window,save}=fixture(t)
 const words=Array.from({length:8},(_,i)=>'水'.repeat(61)+i)
 const result=await save({title,goal:'写山水',learningTrack:'skill',method:'首尾呼应',note:'写了一段',next:'继续',
   work:{name:'稿件',body:'石'.repeat(1100)},check:{required:words,avoid:words.map(s=>'木'+s)}})
 assert.ok(result.ok)
 for(const args of [revised,{note:'另一篇',next:'继续',review:'改稿',work:revised.work},
  {note:'另一篇',next:'继续',method:'再试',reuseCheck:true},{shelve:true,note:'混合',next:'继续'}]){
   const w=window(title),[card]=cards(w)
   assert.equal(card.rules,undefined)
   assert.equal(card.original,undefined)
   assert.equal((await w.apply({ref:card.ref,...args},live)).ok,false)
 }
 assert.equal(read().study.projects[0].number,1)
})

test('展开课题只引用本轮有效想法，释放或未入选时保留原稿不传旧引用',async t=>{
 const {open,read,save}=fixture(t)
 const ref='c'.repeat(16)
 const added=open().manage(scope,{op:'ideaToSkill',revision:read().revision,ideaRef:ref,title,goal:'练习远景'},live,null,r=>r===ref)
 assert.ok(added.ok)
 assert.ok((await save({id:added.id,note:'试写',next:'朗读',work:{name:'初稿',body:'山间吹来风'}})).ok)
 const build=ideaCandidates=>open().offer(scope,{ideaCandidates,studyOnly:true,existingOnly:true})
 const fresh=build([{ref,text:'改成听山谷回声',unknown:'不交付附带信息'}])
 assert.match(fresh.prompt,/"currentIdea":"改成听山谷回声"/)
 assert.doesNotMatch(fresh.prompt,/不交付附带信息/)
 for(const candidate of [[],[{ref:'d'.repeat(16),text:'新的想法'}]]){
   const w=build(candidate)
   assert.ok(!w.prompt.includes(ref)&&!w.reminder.includes(ref))
   assert.doesNotMatch(w.prompt,/改成听山谷回声/)
   assert.match(w.prompt,/山间吹来风/)
 }
 assert.equal(read().study.projects[0].ideaRef,ref)
})

test('重复原练习不能用放下虚增次数，主人建议不能绕过原决定协议',async t=>{
 const {read,start,save,manage}=fixture(t)
 const {id}=await start(title)
 const attempt={id,note:'写了一句新话',next:'再写'}
 assert.ok((await save(attempt)).ok)
 assert.equal((await save({...attempt,shelve:true})).ok,false)
 assert.equal(read().study.projects[0].progress.attempts,2)
 const other=manage({op:'suggest',title:'观察叶片',goal:'找区别'})
 assert.ok(other.ok)
 assert.equal((await save({id:other.id,note:'观察叶脉',next:'再看',shelve:true})).ok,false)
 assert.equal(read().study.projects[0].status,'active')
})

test('旧题浏览轮换跨重启保留，仅实际交给动机窗口后前移',async t=>{
  const {open,start}=fixture(t)
  for(const n of ['山谷','深海','日出','云山'])assert.ok((await start(n+'练笔')).ok)
  const get=()=>open().offerStudyStart(scope,{context:{explore:true}}).window
  const w=get(),first=cards(w).map(x=>x.title)
  assert.ok(first.length)
  assert.deepEqual(cards(get()).map(x=>x.title),first)
  w.delivered()
  assert.ok(cards(get()).every(x=>!first.includes(x.title)))
})
