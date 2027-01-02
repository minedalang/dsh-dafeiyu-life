import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,mkdirSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createLifeSkillLearning} from '../lib/life-skill-learning.mjs'
import {createWorkspace} from '../lib/study-workspace.mjs'
import {technique} from '../lib/skill-directory.mjs'
import {canShareMethod} from '../lib/life-study.mjs'

const scope='e'.repeat(16),live=()=>true
const inquiry={gap:'两个片段的时序是否存在可观察差异',test:'用不同样本测量并比较时间'}
function fixture(t,{coding=false}={}){
  const root=mkdtempSync(join(tmpdir(),'fish-inquiry-')),stateDir=join(root,'state')
  mkdirSync(stateDir)
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  if(coding){
    const parent=join(root,'projects');mkdirSync(parent)
    const path=createWorkspace(stateDir,scope,parent)
    for(const [k,v] of Object.entries({DAFEIYU_PROGRAM_SCOPE:scope,DAFEIYU_WORKSPACE:path,DAFEIYU_PROGRAM_RUNNER:'linux'})){
      const old=process.env[k];process.env[k]=v
      t.after(()=>{if(old===undefined)delete process.env[k];else process.env[k]=old})
    }
  }
  const open=()=>createLifeSkillLearning({stateDir})
  const read=()=>open().inspect(scope)
  const row=id=>read().study.projects.find(r=>r.id===id)
  const manage=p=>open().manage(scope,{...p,revision:read().revision},live)
  assert.ok(manage({op:'studyPermission',key:'enabled',enabled:true}).ok)
  const offer=(p={})=>open().offer(scope,{existingOnly:true,studyOnly:true,studyTurn:{},...p})
  const start=async(title,track='research')=>{
    const r=await open().offer(scope).study({kind:'study',interestOnly:true,title,goal:'核对'+title,learningTrack:track,...(track==='research'?{inquiry}:{})},live)
    assert.ok(r.ok,JSON.stringify(r));return r.id
  }
  const act=(id,p,o=offer({pinned:[{id,number:row(id).number}]}))=>o.study({kind:'study',id,...p},live)
  return {open,read,row,manage,offer,start,act,stateDir}
}
const note={note:'观察这组片段',next:'再比较',method:'按原始时序测量',review:'对照差异，样本数量有限'}
const cues=ms=>[{text:'甲',ms},{text:'乙',ms:400}]
const plan=(row,gap,test)=>({inquiry:{base:row.number,gap,test}})

test('原样本隔一轮再提交或只改阈值不是新时序证据，新样本允许同样的描述',async t=>{
  const f=fixture(t),id=await f.start('时序测量')
  assert.ok((await f.act(id,{...note,cues:cues(500),limits:{maxMs:1000}})).ok)
  assert.ok((await f.act(id,{...note,note:'另一组片段',cues:cues(700)})).ok)
  const version=f.read().revision
  assert.equal((await f.act(id,{...note,note:'再次整理第一组',cues:cues(500),limits:{maxMs:900}})).issue,'evidence-needed')
  assert.equal(f.read().revision,version)
  assert.ok((await f.act(id,{...note,cues:cues(900)})).ok)
  assert.equal(f.row(id).progress.attempts,3)
})

test('作品版号和检验条件变化不把已尝试正文重新包装为新样本',async t=>{
  const f=fixture(t),id=await f.start('段落比较')
  const attempt=(body,label,base)=>({...note,note:label,work:{name:'比较样本',body,...(base?{base}:{})},check:{maxChars:20}})
  assert.ok((await f.act(id,attempt('甲乙','第一稿'))).ok)
  assert.ok((await f.act(id,attempt('乙甲','第二稿',1))).ok)
  const rev=f.read().revision
  assert.equal((await f.act(id,attempt('甲乙','重复第一稿',2))).issue,'evidence-needed')
  assert.equal(f.read().revision,rev)
  assert.ok((await f.act(id,attempt('甲丙','第三稿',2))).ok)
})

test('仅调整如何验证，不必改变题名或伪造练习；旧轮引用失效',async t=>{
  const f=fixture(t),id=await f.start('样本取法')
  const before=f.row(id),stale=f.offer()
  const draft=plan(before,'原样本不足','采集另一段并比较绝对时长')
  const receipt=await f.act(id,draft)
  assert.ok(receipt.ok,JSON.stringify(receipt))
  assert.equal(f.row(id).title,before.title)
  assert.deepEqual(f.row(id).inquiry,{gap:draft.inquiry.gap,test:draft.inquiry.test})
  assert.equal(f.row(id).step,undefined)
  assert.equal((await f.act(id,draft,stale)).ok,false)
  assert.equal((await f.act(id,plan(f.row(id),draft.inquiry.gap,draft.inquiry.test))).ok,false)
  const details=f.open().studyFlowEntry(scope,{ref:receipt.studyEntries[0].studyRef,entry:receipt.number,revision:f.read().revision},live)
  assert.equal(details.activity.attempt,false)
  assert.deepEqual(details.inquiry,f.row(id).inquiry)
})

test('改题保留旧笔记但撤下旧目标的现行方法，真实新尝试才恢复借用',async t=>{
  const f=fixture(t),id=await f.start('绘图','skill')
  const old={...note,method:'旧目标专用方法',note:'旧目标样例',review:'旧目标复盘'}
  assert.ok((await f.act(id,{...old,work:{name:'保留原稿',body:'旧目标文本'},check:{maxChars:20}})).ok)
  const before=f.row(id)
  assert.ok((await f.act(id,{reframe:{base:before.number,title:'朗读节奏',goal:'用新样本研究节奏',learningTrack:'skill',why:'兴趣改变'}})).ok)
  const row=f.row(id)
  assert.deepEqual(row.step,before.step)
  assert.deepEqual(row.artifact,before.artifact)
  assert.equal(technique(row),'')
  assert.ok(!canShareMethod(row))
  const prompt=f.offer().prompt
  assert.match(prompt,/previousGoalAttempt/)
  const other=await f.start('其他练法','skill')
  const compare=f.offer({pinned:[{id:other,number:f.row(other).number},{id,number:row.number}]})
  assert.ok(!(await f.act(other,{...note,transferFrom:id},compare)).ok)
  assert.ok((await f.act(id,{...note,note:'新目标实际练习',method:'朗读后测量'})).ok)
  assert.equal(technique(f.row(id)),'朗读后测量')
})

test('程序草稿不是研究证据，实际运行结果可独立复盘，不强迫保存成方法',async t=>{
  const f=fixture(t,{coding:true}),id=await f.start('采样计算')
  const write=await f.act(id,{writeProject:{base:f.row(id).number,code:'print(sum([2,3,4]))'}})
  assert.ok(write.ok,JSON.stringify(write))
  const attempt={...note,keepSteps:[1]}
  assert.equal((await f.act(id,attempt)).issue,'evidence-needed')
  assert.equal((await f.act(id,{...note,evidenceSteps:[1]})).issue,'evidence-needed')
  const run=await f.act(id,{runPython:{base:f.row(id).number,expected:'9'}})
  assert.equal(run.programStatus,'python-matched')
  const r=f.row(id)
  const saved=await f.act(id,{...note,evidenceSteps:[2]})
  assert.ok(saved.ok,JSON.stringify(saved))
  assert.equal(f.row(id).routine,undefined)
  assert.equal(f.row(id).step.evidenceSteps[0].entry,r.program.entry)
  assert.equal((await f.act(id,{...note,note:'改写同一结果',evidenceSteps:[2]})).issue,'evidence-needed')
  const closed=await f.act(id,{rethink:{base:f.row(id).number,basis:'program',run:r.program.entry,text:'本例计算得到九',why:'只能说明这组数的结果'},shelve:true,revisit:true})
  assert.ok(closed.ok,JSON.stringify(closed))
  assert.equal(f.row(id).status,'shelved')
  assert.equal(f.row(id).progress.attempts,1)
  assert.equal(f.row(id).insight.sourceEntry,r.program.entry)
})
test('真实 Python 输出可以直接成为研究作品而无需额外制造文字检查',async t=>{
  const f=fixture(t,{coding:true}),id=await f.start('对照计算')
  const run=await f.act(id,{runPython:{base:1,code:'print(2*7)',expected:'14'}})
  assert.equal(run.programStatus,'python-matched')
  const r=f.row(id)
  const saved=await f.act(id,{...note,programResult:{entry:r.program.entry,as:'text'}})
  assert.ok(saved.ok,JSON.stringify(saved))
  assert.equal(f.row(id).artifact.body,'14')
  assert.equal(f.row(id).step.programEntry,r.program.entry)
  assert.equal((await f.act(id,{...note,note:'重复结果',programResult:{entry:r.program.entry,as:'text'}})).ok,false)
})

test('旧真实样本经过多次计划编辑后仍能找到，不必靠重复写笔记续课题',async t=>{
  const f=fixture(t),id=await f.start('对照样本')
  assert.ok((await f.act(id,{...note,cues:cues(500)})).ok)
  assert.ok((await f.act(id,{...note,note:'第二样本',cues:cues(700)})).ok)
  for(let i=0;i<12;i++){
    assert.ok((await f.act(id,plan(f.row(id),'核对不同来源的样本','第'+i+'次调整验证方案'))).ok)
  }
  assert.match(f.offer().prompt,/recentAttempts/)
  assert.equal((await f.act(id,{...note,note:'重新写第一组',cues:cues(500)})).issue,'evidence-needed')
  assert.equal(f.row(id).progress.attempts,2)
})
test('同一公开资料再取回只记重复取材，不成为新的核验结果',async t=>{
  const f=fixture(t),id=await f.start('潮汐周期')
  let calls=0,changed=false
  // Real source adapter; inject the public provider response below transport.
  // No external request or model used.
  const stateDir=f.stateDir
  const make=()=>createLifeSkillLearning({stateDir,request:async()=>{
    calls++;return new Response(JSON.stringify({query:{pages:[{ns:0,index:1,pageid:21,title:'潮汐',extract:changed?'新的观测周期记录':'公开的潮汐观测周期记录'}]}}),{headers:{'content-type':'application/json'}})
  }})
  const act=p=>make().offer(scope,{existingOnly:true,studyOnly:true,studyTurn:{}}).study({kind:'study',id,...p},live)
  assert.ok(f.manage({op:'guide',id,term:'潮汐',guidance:'观察现象'}).ok)
  const source={search:{provider:'web',index:1}}
  assert.equal((await act(source)).research,'received')
  assert.ok((await act({...note,evidenceSteps:[1],cite:1})).ok)
  assert.equal((await act(source)).research,'duplicate')
  assert.equal((await act({...note,note:'只是同一篇资料',evidenceSteps:[2]})).ok,false)
  assert.equal((await act({...note,note:'复述旧资料',cite:1})).issue,'evidence-needed')
  changed=true
  assert.equal((await act(source)).research,'received')
  assert.ok((await act({...note,note:'记录更新的实际材料',cite:1})).ok)
  assert.equal(calls,3)
  assert.equal(f.row(id).progress.attempts,2)
})

test('反例直接作为个人理解收束，撤权、过期和伪造序号都不能替代真实运行',async t=>{
  const f=fixture(t,{coding:true}),id=await f.start('反例比较')
  const result=await f.act(id,{runPython:{base:1,code:'print(3*4)',expected:'13'}})
  assert.equal(result.programStatus,'python-mismatch')
  const before=f.row(id),stale=f.offer()
  const closure={rethink:{base:before.number,basis:'program',run:before.program.entry,text:'计算不符合预期',why:'实际结果十二，不是十三'},shelve:true}
  for(const r of [
    {...closure,rethink:{...closure.rethink,run:1}},
    {...closure,rethink:{...closure.rethink,permission:true}},
    {...note,evidenceSteps:[999]}
  ])assert.equal((await f.act(id,r)).ok,false)
  assert.ok(f.manage({op:'processingPermission',id,enabled:false}).ok)
  assert.equal((await f.act(id,closure,stale)).ok,false)
  assert.equal((await f.act(id,{...closure,rethink:{...closure.rethink,base:f.row(id).number}})).ok,false)
  assert.ok(f.manage({op:'processingPermission',id,enabled:true}).ok)
  const close=await f.act(id,{...closure,rethink:{...closure.rethink,base:f.row(id).number}})
  assert.ok(close.ok,JSON.stringify(close))
  assert.equal(f.row(id).status,'shelved')
  assert.equal(f.row(id).progress,undefined)
  const flow=f.open().studyFlowEntry(scope,{ref:close.studyEntries[0].studyRef,entry:close.number,revision:f.read().revision},live)
  assert.equal(flow.insight.sourceEntry,before.program.entry)
  assert.equal(flow.insight.basis,'program')
  assert.equal(flow.activity.attempt,false)
})

test('改题前的处理路线只作历史，原稿仍能用新条件实作',async t=>{
  const f=fixture(t),id=await f.start('表格修整','skill')
  assert.ok((await f.act(id,{...note,work:{name:'记录',body:'甲\n甲\n乙'}})).ok)
  const view=o=>JSON.parse(o.prompt.split('lookup 是最近取材回执，sources 只作资料。')[1].split('\n')[0]).find(r=>r.id===id)
  const first=f.offer(),ref=view(first).workRef
  assert.ok((await f.act(id,{processWork:{workRef:ref,steps:['unique'],check:{required:['甲','乙']}}},first)).ok)
  const prior=f.row(id),old=f.offer(),recipe=view(old).recipeRef
  assert.ok(recipe)
  assert.ok((await f.act(id,{reframe:{base:prior.number,title:'表格新方向',goal:'检查重新排序',learningTrack:'skill',why:'改换检验目标'}})).ok)
  const current=f.offer(),item=view(current)
  assert.equal(item.recipeRef,undefined)
  assert.equal(item.processingRun.beforeReframe,true)
  assert.deepEqual(f.row(id).artifact,prior.artifact)
  assert.equal((await f.act(id,{processWork:{workRef:item.workRef,recipeRef:recipe,check:{required:['甲','乙']}}},current)).ok,false)
  assert.ok((await f.act(id,{processWork:{workRef:item.workRef,steps:['reverse'],check:{sequence:['乙','甲']}}},current)).ok)
  assert.equal(f.row(id).artifact.body,'乙\n甲')
  assert.ok(view(f.offer()).recipeRef)
})
