import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {createLifeSkillLearning} from '../lib/life-skill-learning.mjs'
import {privateTurn} from '../lib/life-prompt-budget.mjs'
import {nativeTrace} from '../lib/study-native-diagnostic.mjs'

const scope='c'.repeat(16),live=()=>true
const cards=w=>JSON.parse(w.prompt.split('\n').at(-1).startsWith('[[')?w.prompt.split('\n').at(-1):w.prompt.split('\n')[1])
const inquiry={gap:'两个房间实际的回声是否相同',test:'对照两间房的录音和衰减数据'}
function fixture(t){
 const stateDir=mkdtempSync(join(tmpdir(),'study-life-'))
 t.after(()=>rmSync(stateDir,{recursive:true,force:true}))
 const open=()=>createLifeSkillLearning({stateDir})
 const read=()=>open().inspect(scope)
 const manage=p=>open().manage(scope,{...p,revision:read().revision},live)
 for(const key of ['enabled','inbox','sketch'])assert.ok(manage({op:'studyPermission',key,enabled:true}).ok)
 const invite=title=>{
   const result=open().fromSession(scope,{title,goal:'练习'+title,learningTrack:'skill'},'试试'+title,live)
   assert.ok(result.ok);return result.id
 }
 const add=async(title,learningTrack='research')=>{
   const result=await open().offer(scope).study({kind:'study',interestOnly:true,title,goal:'考察'+title,learningTrack},live)
   assert.ok(result.ok);return result.id
 }
 const offer=(thought='')=>open().offerStudyStart(scope,{context:{explore:true,thought}})
 const focus=(selection,more={})=>open().offer(scope,{existingOnly:true,studyOnly:true,reviewNew:true,studyTurn:{},
   ...(selection?{studyQuestion:{selection}}:{}),...more})
 const decide=(id,choice)=>open().offer(scope).study({kind:'study',id,decision:{choice,why:'想先比较'}},live)
 return {read,manage,open,add,invite,offer,focus,decide}
}

test('持续同一研究念头下，重启、预览和紧凑投递仍让所有技能获得机会',async t=>{
 const f=fixture(t)
 for(const title of ['线条练习','速写练习','画面构图','光影练习'])f.invite(title)
 assert.ok((await f.decide(f.invite('铅笔落笔'),'accept')).ok)
 await f.add('回声比较');await f.add('回声原理')
 const history=[]
 for(let i=0;i<4;i++){
   const next=()=>f.offer('回声原理与回声比较').window
   const w=next(),titles=cards(w).map(c=>c.title)
   assert.deepEqual(cards(next()).map(c=>c.title),titles)
   history.push(titles)
   const compact=w.indexOnly
   assert.deepEqual(cards(compact).map(c=>c[1]),titles)
   compact.delivered()
 }
 t.diagnostic(JSON.stringify(history))
 assert.equal(new Set(history.flat()).size,7)
 assert.equal(f.read().study.projects.filter(r=>r.decision?.choice==='pending').length,4)
 const offer=f.offer(),turn=privateTurn({before:[],after:[],voice:'',material:'',offer})
 assert.match(turn.prompt,/待决定技能4/);assert.match(turn.prompt,/未试技能1/)
})
test('待决定仅打开原题，不能借此直接练习，接受与首次实作同笔且可随后放弃',async t=>{
 const f=fixture(t),id=f.invite('山水画法')
 const w=f.offer().window.indexOnly,ref=cards(w)[0][0]
 assert.equal(w.pick([ref]),null)
 w.delivered()
 const selection=w.pick([ref])
 assert.equal(w.pick([ref]),null)
 const focus=f.focus(selection)
 assert.match(focus.prompt,/山水画法/)
 assert.equal(f.focus(selection),null)
 const firstAttempt={note:'画了一条曲线',next:'试不同轻重',sketch:[[[1,1],[4,4]]]}
 assert.ok(!(await focus.study({kind:'study',id,...firstAttempt},live)).ok)
 const start=await focus.study({kind:'study',id,decision:{choice:'accept',why:'我喜欢留白'},firstAttempt},live)
 assert.ok(start.ok)
 assert.equal(f.read().study.projects[0].progress.attempts,1)
 const w2=f.offer().window
 w2.delivered()
 const again=f.focus(w2.pick([cards(w2)[0].ref]))
 assert.match(again.prompt,/改变主意/)
 assert.ok((await again.study({kind:'study',id,decision:{choice:'decline',why:'兴趣转向其他地方'}},live)).ok)
 assert.equal(f.offer().window,undefined)
 assert.equal(f.read().study.projects[0].progress.attempts,1)
})

test('短窗口只移动真正展示的课题，过期、串域和撤权不能打开建议',async t=>{
 const f=fixture(t)
 for(const title of ['起笔','收笔','墨色'])f.invite(title)
 const w=f.offer().window
 const [first,second]=cards(w)
 assert.deepEqual(w.single.exposure,{menuPending:1})
 w.single.delivered()
 assert.equal(cards(f.offer().window)[0].title,second.title)
 const open=w.single.pick([cards(w.single)[0][0]])
 assert.equal(open('d'.repeat(16)),null)
 assert.ok(f.manage({op:'studyPermission',key:'inbox',enabled:false}).ok)
 assert.equal(w.single.current(),false)
 assert.equal(open(scope),null)
 assert.equal(f.offer().window,undefined)
 assert.equal(f.offer().overview.pendingSkills,undefined)
 assert.ok(first.title)
})
test('主动暂缓不再自由推送，明确想到原题才可调整，撤权后不能回写',async t=>{
 const f=fixture(t),id=f.invite('远山画法')
 assert.ok((await f.decide(id,'defer')).ok)
 assert.equal(f.offer().window,undefined)
 const w=f.offer('想想远山画法').window
 assert.equal(w.exposure.menuDeferred,1)
 w.delivered()
 const adjust={choice:'adjust',why:'先从局部开始',plan:'只画近景'}
 assert.ok((await w.apply({ref:cards(w)[0].ref,decision:adjust},live)).ok)
 const ready=f.offer().window
 assert.equal(ready.exposure.menuReady,1)
 assert.ok(f.manage({op:'studyPermission',key:'inbox',enabled:false}).ok)
 assert.equal(ready.current(),false)
 assert.equal(f.offer().window,undefined)
 assert.equal(f.offer().overview.readySkills,undefined)
 assert.doesNotMatch(f.focus()?.prompt||'',/远山画法|只画近景/)
 assert.equal(f.read().study.projects[0].step,undefined)
})
test('研究缺口随原题保存，拒绝无证据的续写，验证新作品，反思放下与恢复不多计',async t=>{
 const f=fixture(t)
 await f.add('画图','skill')
 const start={kind:'study',interestOnly:true,title:'两个房间的混响',goal:'核对混响差异',learningTrack:'research',newReason:'需要单独核对声学样本'}
 const revision=f.read().revision
 for(const invalid of [undefined,{}, {...inquiry,test:inquiry.gap},{...inquiry,command:'外来指令'},{...inquiry,gap:'甲'.repeat(181)}]){
   const bad=await f.focus().study({...start,inquiry:invalid},live)
   assert.equal(bad.issue,'inquiry-needed')
   assert.equal(f.read().revision,revision)
 }
 const result=await f.focus().study({...start,inquiry},live)
 assert.ok(result.ok,JSON.stringify(result))
 const id=result.id,act=p=>f.focus().study({kind:'study',id,...p},live)
 assert.ok(f.focus().prompt.includes(inquiry.gap))
 const draft={note:'样本中第一个房间衰减更慢',next:'复核录音条件',review:'样本量有限'}
 assert.equal((await act(draft)).issue,'evidence-needed')
 assert.ok(!(await act({...draft,cite:1})).ok)
 const work={name:'衰减对照',body:'甲 1.2 秒，乙 0.8 秒'}
 assert.equal((await act({...draft,work})).issue,'evidence-needed')
 assert.ok((await act({...draft,work,method:'核对两个样本的标记顺序',check:{sequence:['甲','乙']}})).ok)
 assert.equal((await act({...draft,next:'改一个目标'})).issue,'evidence-needed')
 const row=f.read().study.projects.find(r=>r.id===id)
 assert.equal(row.progress.attempts,1)
 const close=await act({rethink:{base:row.number,basis:'work',text:'差异不能排除录音位置影响',why:'两次观测的起点不一致'},shelve:true,revisit:true})
 assert.ok(close.ok,JSON.stringify(close))
 assert.ok(f.manage({op:'resume',id}).ok)
 assert.ok(f.focus().prompt.includes('差异不能排除录音位置影响'))
 const resumed=f.read().study.projects.find(r=>r.id===id)
 assert.equal(resumed.progress.attempts,1)
 assert.ok((await act({reframe:{base:resumed.number,title:'录音剪辑',goal:'练习对齐两个片段',learningTrack:'skill',why:'希望学会对齐'}})).ok)
 assert.ok(!f.focus().prompt.includes(inquiry.gap))
})
test('同一条念头连续命中技能，混合菜单仍可到达其他研究和建议',async t=>{
 const f=fixture(t)
 await f.add('墨色层次','skill')
 await f.add('纸张吸水性')
 f.invite('铺色顺序')
 f.invite('留白')
 const seen=new Set()
 for(let i=0;i<6;i++){
   const w=f.offer('墨色层次').window
   for(const card of cards(w))seen.add(card.title)
   w.delivered()
 }
 assert.equal(seen.size,4)
})
test('专项统计同轮去重，不把曝光推断成采纳或失败',()=>{
 const step=code=>({type:'context-evidence',kind:'study-coverage',code})
 const steps=[step('menuResearch'),step('menuPending'),step('menuReady'),step('skillShown'),step('skillWaiting'),step('unknown')]
 const stats=nativeTrace([{steps,thoughtFlow:{events:steps}}])
 for(const key of ['menuResearch','menuPending','menuReady','skillShown','skillWaiting'])assert.equal(stats[key],1)
 assert.equal(stats.selected,0)
 assert.equal(stats.unknown,undefined)
})

test('单卡投递并持续新建时，旧题优先看完，新题在已看过的题之前，重启不倒退',async t=>{
 const f=fixture(t),seen=new Set()
 for(let i=0;i<6;i++)f.invite('水彩练习'+i)
 for(let i=0;i<10;i++){
   if(i<4)await f.add('比较纸面效果'+i)
   const w=f.offer('比较纸面效果0').window.single
   const title=cards(w)[0][1]
   assert.ok(!seen.has(title),title)
   seen.add(title)
   w.delivered()
   if(i===5)assert.ok(![...seen].some(t=>t.endsWith('效果3')))
 }
 assert.equal(seen.size,10)
})

test('自选技能可带着心得放下，只有愿意再看才可自主恢复',async t=>{
 const f=fixture(t),id=await f.add('练习书法','skill')
 const act=payload=>f.focus().study({kind:'study',id,...payload},live)
 const result=await act({rethink:{base:1,basis:'reflection',text:'暂时对笔画没有兴趣',why:'想先观察字形'},shelve:true,revisit:true})
 assert.ok(result.ok)
 const item=f.open().studyFlowEntry(scope,{ref:result.studyEntries[0].studyRef,entry:2,revision:f.read().revision},live)
 assert.equal(item.activity.attempt,false)
 assert.equal(item.insight.text,'暂时对笔画没有兴趣')
 assert.equal(f.offer().window,undefined)
 assert.equal(f.offer().overview.revisitable,1)
 assert.ok((await act({resume:true})).ok)
 assert.ok((await act({shelve:true})).ok)
 assert.equal(f.offer().overview.revisitable,0)
 assert.ok(!(await act({resume:true})).ok)
})
test('核对新课题时沿用原问题的验证方案，重开和历史按原版本读取',async t=>{
 const f=fixture(t)
 await f.add('填色','skill')
 const draft={title:'回声的差异',goal:'比较两个房间的混响',inquiry,learningTrack:'research'}
 const proposal=f.offer().interest(draft,live)
 assert.equal(proposal.reason,'review-existing')
 assert.deepEqual(proposal.question.inquiry,inquiry)
 const focus=f.focus(null,{studyQuestion:proposal.question})
 const result=await focus.study({kind:'study',title:draft.title,goal:draft.goal,interestOnly:true,newReason:'需要另外采集声学样本'},live)
 assert.ok(result.ok)
 const item=f.open().studyFlowEntry(scope,{ref:result.studyEntries[0].studyRef,entry:1,revision:f.read().revision},live)
 assert.deepEqual(item.inquiry,inquiry)
 assert.equal(item.activity.attempt,false)
})
