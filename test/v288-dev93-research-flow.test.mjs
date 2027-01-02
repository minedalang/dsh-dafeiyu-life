import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createLifeSkillLearning} from '../lib/life-skill-learning.mjs'
import {projectLifeContinuity} from '../lib/life-decision-trace.mjs'

const scope='a'.repeat(16),other='b'.repeat(16),live=()=>true
const seed={kind:'study',title:'理解水汽凝结',goal:'查清凝结核如何影响液滴形成',note:'旧尝试一：比较两种解释的前提',method:'列出假设',review:'尚无独立数据',next:'比较不同条件'}
function fixture(t){
 const stateDir=mkdtempSync(join(tmpdir(),'fish-research-'))
 t.after(()=>rmSync(stateDir,{recursive:true,force:true}))
 let now=Date.now()
 const open=()=>createLifeSkillLearning({stateDir,now:()=>++now})
 const read=()=>open().inspect(scope)
 const manage=(p)=>open().manage(scope,{...p,revision:read().revision},live)
 assert.ok(manage({op:'studyPermission',key:'enabled',enabled:true}).ok)
 const offer=()=>open().offer(scope,{existingOnly:false})
 const save=(p,o=offer(),current=live)=>o.study({kind:'study',...p},current)
 const detail=(p,revision=read().revision,which=scope)=>open().studyFlowEntry(which,{ref:p.studyRef,entry:p.studyEntry,revision},live)
 return {open,read,manage,offer,save,detail}
}

test('旧自选题可由鱼鱼在真实新尝试时同时明确分类，原记录不变，失败不部分保存',async t=>{
 const f=fixture(t)
 const first=await f.save(seed),id=first.id
 assert.equal(f.read().study.projects[0].learningTrack,undefined)
 const before=f.read().revision
 for(const invalid of [
   {learningTrack:'research'},{learningTrack:'unknown',classificationWhy:'理解材料'},
   {classificationWhy:'只有理由'},{learningTrack:'research',classificationWhy:''}
 ]){
   assert.equal((await f.save({id,note:'新的独立对照',next:'继续核验',...invalid})).ok,false)
   assert.equal(f.read().revision,before)
 }
 const note={id,note:'第二次：明确比较两种凝结机制',next:'用实际样本对照',learningTrack:'research',classificationWhy:'目标是理解证据与条件'}
 const stale=f.offer()
 const receipt=await f.save(note)
 assert.equal(receipt.ok,true);assert.equal(receipt.organizedCount,1)
 const row=f.read().study.projects[0]
 assert.equal(row.learningTrack,'research');assert.equal(row.progress.attempts,2);assert.equal(row.organized.why,note.classificationWhy)
 assert.deepEqual(receipt.studyEntries,[{studyRef:row.studyRef,studyEntry:2}])
 assert.equal(Object.keys(receipt).includes('studyEntries'),false)
 assert.equal((await f.save(note,stale)).ok,false)
 assert.equal((await f.save({...note,note:'尝试重新分类',learningTrack:'skill'})).ok,false)
 assert.equal(f.read().study.projects[0].progress.attempts,2)
 const firstDetail=f.detail(first.studyEntries[0])
 assert.equal(firstDetail.step.note,seed.note);assert.equal(firstDetail.learningTrack,undefined)
 assert.equal(f.detail(receipt.studyEntries[0]).organized.why,note.classificationWhy)
 assert.throws(()=>f.detail(receipt.studyEntries[0],before))
 assert.throws(()=>f.detail(receipt.studyEntries[0],0,other))
 assert.throws(()=>f.open().studyFlowEntry(scope,{ref:row.studyRef,entry:2,revision:f.read().revision},()=>false))
 assert.throws(()=>f.detail({studyRef:row.studyRef,studyEntry:900}))
})

test('研究窗口只给展开题的真实历史尝试，分类与阶段性理解及放下可一笔保存且不新增计数',async t=>{
 const f=fixture(t)
 const {id}=await f.save(seed)
 for(const [i,note] of ['第二次：检查一个实际反例','第三次：发现资料只涉及理论条件','第四次：观察到缺少实验数据'].entries()){
   assert.ok((await f.save({id,note,method:'独立方法'+i,review:'记录差异'+i,next:'检验不同条件'})).ok)
 }
 const prompt=f.offer().prompt
 assert.match(prompt,/recentAttempts/)
 for(const note of ['第二次：检查一个实际反例','第三次：发现资料只涉及理论条件','旧尝试一：比较两种解释的前提','第四次：观察到缺少实验数据'])assert.ok(prompt.includes(note),note)
 assert.match(prompt,/不再记一次尝试/)
 const prior=f.read().study.projects[0]
 const draft={id,rethink:{base:prior.number,basis:'attempt',text:'理论机制已明确，但缺实际样本',why:'已有推导与资料局限'},shelve:true,revisit:true,learningTrack:'research',classificationWhy:'理解机制并检验证据'}
 const receipt=await f.save(draft)
 assert.equal(receipt.ok,true)
 const row=f.read().study.projects[0]
 assert.equal(row.status,'shelved');assert.equal(row.revisit,true);assert.equal(row.learningTrack,'research')
 assert.equal(row.progress.attempts,4);assert.equal(row.step.note,'第四次：观察到缺少实验数据')
 const detail=f.detail(receipt.studyEntries[0])
 assert.equal(detail.activity.attempt,false);assert.equal(detail.step,undefined);assert.equal(detail.insight.text,draft.rethink.text)
 assert.equal(detail.organized.why,draft.classificationWhy);assert.equal(detail.event,'shelve')
 assert.ok(f.manage({op:'resume',id}).ok)
 assert.match(f.offer().prompt,/理论机制已明确/)
 const old=f.offer(),revision=f.read().revision
 assert.ok(f.manage({op:'pause',id}).ok)
 assert.equal((await f.save({id,note:'不能恢复',next:'再次尝试'},old)).ok,false)
 assert.equal(f.read().revision,revision+1)
})

test('角色课题读当时参考信息，未分类建议与已分类研究不允许借续学越界，更早记录可精确读取',async t=>{
 const f=fixture(t)
 const owner=f.manage({op:'suggest',title:'识别虚构形象',goal:'核对描绘的外观',reference:{label:'示例角色甲',features:'蓝色斗篷',edition:'初版'}})
 assert.ok(owner.ok)
 assert.equal((await f.save({id:owner.id,note:'观察帽檐',next:'继续核对',learningTrack:'research',classificationWhy:'根据外形判断'})).ok,false)
 const role=await f.save({title:'比较虚构形象',goal:'观察不同造型的共同特征',learningTrack:'research',note:'仅观察轮廓',next:'看看资料'})
 assert.ok(role.ok)
 const original=f.read().study.projects.find(r=>r.id===role.id)
 assert.ok(f.manage({op:'guide',id:role.id,guidance:'观察特征',term:'',reference:{label:'示例角色乙',features:'圆帽和条纹',edition:'版本乙'}}).ok)
 const roleReceipt=await f.save({id:role.id,note:'轮廓与条纹差别',next:'核对画面',method:'对照两种特征'})
 assert.ok(roleReceipt.ok)
 for(let i=0;i<9;i++)assert.ok((await f.save({id:role.id,note:'第'+i+'条独立记录',next:'复核资料'})).ok)
 const d=f.detail(roleReceipt.studyEntries[0])
 assert.equal(d.title,original.title);assert.equal(d.reference.label,'示例角色乙');assert.equal(d.step.note,'轮廓与条纹差别')
 assert.equal(d.reference.edition,'版本乙');assert.equal(d.step.next,'核对画面')
 assert.equal(f.detail(role.studyEntries[0]).reference,undefined)
 assert.equal(JSON.stringify(d).includes('previous'),false)
 assert.equal(JSON.stringify(d).includes('scope'),false)
})

test('多题分类回执逐项引用，连续性投影仅保留已核验形状与入账版号', async t=>{
 const f=fixture(t)
 const a=await f.save(seed)
 const b=await f.save({title:'记录鸟鸣',goal:'对照不同节奏',note:'实际听到一长一短',next:'比较更长段落'})
 const batch=await f.save({organize:[{id:a.id,track:'research',why:'比较证据'},{id:b.id,track:'skill',why:'训练辨别能力'}]})
 assert.ok(batch.ok);assert.equal(batch.studyEntries.length,2)
 const steps=batch.studyEntries.map(x=>({at:1,type:'context-evidence',kind:'study-entry',code:'setTrack',...x,title:'PRIVATE'}))
 const arbitrary={at:2,type:'context-evidence',kind:'study-motivation',code:'offered',...batch.studyEntries[0]}
 const malformed={at:3,type:'context-evidence',kind:'study-entry',code:'learn',studyRef:'private',studyEntry:2}
 const result=projectLifeContinuity({steps:[...steps,arbitrary,malformed]}).events
 assert.equal(result[0].studyEntry,2);assert.equal(result[1].studyRef,batch.studyEntries[1].studyRef)
 assert.equal(result[2].studyRef,undefined);assert.equal(result[3].studyEntry,undefined)
 assert.doesNotMatch(JSON.stringify(result),/PRIVATE|private/)
 for(const ref of batch.studyEntries)assert.equal(f.detail(ref).event,'setTrack')
})
