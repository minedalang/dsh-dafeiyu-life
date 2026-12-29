import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {studyBook} from '../lib/life-study.mjs'

function fixture(){
  const scope='a'.repeat(16), store=new Map(), now=()=>1700000000000
  const read=(head,id)=>{
    const row=store.get(head)
    assert.equal(row?.id,id)
    return structuredClone(row)
  }
  const publish=(row)=>{
    const head=createHash('sha256').update(JSON.stringify(row)).digest('hex')
    store.set(head,structuredClone(row))
    data.revision++
    return head
  }
  const data={scope,revision:0,study:{enabled:true,processSelf:true,web:true,bili:true,library:true,internet:false,
    sketch:true,inbox:true,sessionImages:true,ownerVision:true,ownerShowcase:true,subjects:true,archive:true,
    visualPractice:true,visualRecognition:true,projects:[]}}
  return {book:studyBook(data,read,publish,now),live:()=>true}
}

test('legacy topics stay unclassified until explicitly classified without inventing attempts',()=>{
  const {book,live}=fixture()
  const research=book.interest({title:'鲸鱼的季节迁移',goal:'理解迁移规律'},live)
  assert.equal(book.rows()[0].learningTrack,undefined)
  const promoted=book.manage({op:'setTrack',id:research.id,learningTrack:'skill'},live)
  assert.equal(promoted.id,research.id)
  assert.equal(book.rows()[0].learningTrack,'skill')
  assert.equal(book.history(research.id)[0].event,'setTrack')
})

test('a retained idea creates one linked skill topic and duplicate promotion is rejected',()=>{
  const {book,live}=fixture(),ideaRef='b'.repeat(16)
  const created=book.manage({op:'ideaToSkill',title:'绘制奶蛙',goal:'形成可复用的绘制流程',ideaRef},live)
  const row=book.rows()[0]
  assert.equal(created.id,row.id)
  assert.equal(row.learningTrack,'skill')
  assert.equal(row.ideaRef,ideaRef)
  assert.throws(()=>book.manage({op:'ideaToSkill',title:'绘制奶蛙',goal:'再次建立',ideaRef},live),/unchanged/)
})

test('same-track merge preserves the target and marks the source with lineage',()=>{
  const {book,live}=fixture()
  const target=book.interest({title:'红石计算器',goal:'理解计算流程',learningTrack:'research'},live)
  const source=book.manage({op:'suggest',title:'红石数值运算',goal:'理解数值运算',learningTrack:'research'},live)
  const result=book.manage({op:'merge',targetId:target.id,sourceId:source.id},live)
  assert.deepEqual(result,{mergedInto:target.id,mergedSource:source.id})
  const rows=book.rows(),main=rows.find(row=>row.id===target.id),merged=rows.find(row=>row.id===source.id)
  assert.deepEqual(main.mergedProjects,[source.id])
  assert.equal(merged.status,'shelved')
  assert.equal(merged.mergedInto,target.id)
  assert.throws(()=>book.manage({op:'merge',targetId:target.id,sourceId:source.id},live),/conflict/)
})

test('research and skill topics cannot be merged across tracks',()=>{
  const {book,live}=fixture()
  const research=book.interest({title:'理解信息流',goal:'整理概念',learningTrack:'research'},live)
  const skill=book.manage({op:'suggest',title:'制作视频',goal:'形成剪辑流程',learningTrack:'skill'},live)
  assert.throws(()=>book.manage({op:'merge',targetId:research.id,sourceId:skill.id},live),/conflict/)
})

import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createLifeSkillLearning} from '../lib/life-skill-learning.mjs'

test('private practice promotes only a currently offered retained idea, with real persisted lineage',async t=>{
  const stateDir=mkdtempSync(join(tmpdir(),'idea-skill-'))
  t.after(()=>rmSync(stateDir,{recursive:true,force:true}))
  const scope='a'.repeat(16),ref='b'.repeat(16),live=()=>true
  const open=()=>createLifeSkillLearning({stateDir})
  const book=open(),manage=(body,ideaCurrent)=>book.manage(scope,{...body,revision:open().inspect(scope).revision},live,null,ideaCurrent)
  assert.ok(manage({op:'studyPermission',key:'enabled',enabled:true}).ok)
  assert.ok(manage({op:'studyPermission',key:'inbox',enabled:true}).ok)
  const research=manage({op:'suggest',title:'潮汐',goal:'理解潮汐规律',learningTrack:'research'})
  assert.ok(research.ok)
  const proposal={kind:'study',interestOnly:true,title:'绘制奶蛙',goal:'形成可复用画法',newReason:'不同于研究潮汐',learningTrack:'skill',ideaRef:ref}
  assert.equal((await open().offer(scope,{existingOnly:true,studyOnly:true,reviewNew:true}).study(proposal,live)).ok,false)
  const offer=()=>open().offer(scope,{existingOnly:true,studyOnly:true,ideaCandidates:[{ref,text:'如何画奶蛙'}]})
  assert.match(offer().prompt,new RegExp(ref))
  assert.equal((await offer().study({...proposal,ideaRef:'c'.repeat(16)},live)).ok,false)
  const result=await offer().study(proposal,live)
  assert.ok(result.ok,JSON.stringify(result))
  const snapshot=open().inspect(scope)
  assert.equal(snapshot.study.projects.find(x=>x.id===result.id).ideaRef,ref)
  assert.equal(snapshot.study.projects.find(x=>x.id===result.id).learningTrack,'skill')
  assert.equal(snapshot.study.projects.find(x=>x.id===result.id).origin,'self')
  assert.deepEqual(open().researchProjects(scope).map(x=>x.id),[research.id])
  assert.equal((await offer().study({...proposal,title:'再画一次'},live)).ok,false)
  assert.equal(manage({op:'ideaToSkill',ideaRef:'c'.repeat(16),title:'未知来源',goal:'练习'}).ok,false)
  assert.ok(manage({op:'ideaToSkill',ideaRef:'c'.repeat(16),title:'剪辑视频',goal:'形成剪辑流程'},r=>r==='c'.repeat(16)).ok)
  assert.equal(open().inspect('d'.repeat(16)).study.projects.length,0)
})

test('model merge commits both heads together, preserves source history and prevents reopening',async t=>{
  const stateDir=mkdtempSync(join(tmpdir(),'idea-merge-'))
  t.after(()=>rmSync(stateDir,{recursive:true,force:true}))
  const scope='a'.repeat(16),live=()=>true
  const open=()=>createLifeSkillLearning({stateDir})
  const manage=body=>open().manage(scope,{...body,revision:open().inspect(scope).revision},live)
  assert.ok(manage({op:'studyPermission',key:'enabled',enabled:true}).ok)
  const a=manage({op:'suggest',title:'红石计算',goal:'理解计算流程',learningTrack:'research'}),b=manage({op:'suggest',title:'红石数值运算',goal:'理解逻辑门',learningTrack:'research'})
  assert.ok(a.ok&&b.ok)
  const offer=open().offer(scope,{existingOnly:true,studyOnly:true})
  const result=await offer.study({kind:'study',id:a.id,merge:{sourceId:b.id}},live)
  assert.ok(result.ok,JSON.stringify(result))
  const snapshot=open().inspect(scope)
  assert.equal(snapshot.study.projects.find(x=>x.id===b.id).mergedInto,a.id)
  assert.equal(snapshot.study.projects.find(x=>x.id===b.id).status,'shelved')
  assert.equal(manage({op:'resume',id:b.id}).ok,false)
  assert.deepEqual(open().studyHistory(scope,{id:b.id,revision:snapshot.revision},live).map(x=>x.event),['merge','suggest'])
  assert.ok(snapshot.study.studyTrace.some(x=>x.id===b.id&&x.mergedInto===a.id))
})

test('management route revalidates retained idea against current scoped ledger, not a guessed hash',async t=>{
  const {default:vm}=await import('node:vm')
  const {readFileSync}=await import('node:fs')
  const {retainedThoughtReference}=await import('../lib/life-opportunities.mjs')
  const {explicitManagementIntent}=await import('../lib/management-host-auth.mjs')
  const {createStudyActivity}=await import('../lib/study-session-activity.mjs')
  const stateDir=mkdtempSync(join(tmpdir(),'idea-route-'))
  t.after(()=>rmSync(stateDir,{recursive:true,force:true}))
  const scope='a'.repeat(16),foreign='b'.repeat(16)
  const book=createLifeSkillLearning({stateDir}),live=()=>true
  for(const key of ['enabled','inbox'])assert.ok(book.manage(scope,{op:'studyPermission',key,enabled:true,revision:book.inspect(scope).revision},live).ok)
  let rows=[{id:'local-idea',text:'想画奶蛙'}]
  const ref=retainedThoughtReference(scope,rows[0].id)
  const source=readFileSync(new URL('../index.js',import.meta.url),'utf8')
  const start=source.indexOf("    if(path==='/api/bili-duty/local-skill-learning')"),end=source.indexOf('    const localThoughtAccess=',start)
  const handler=vm.runInNewContext('(async(path,req,res)=>{'+source.slice(start,end)+'})',{
    explicitManagementIntent,retainedThoughtReference,url:new URL('http://localhost/'),studyActivity:createStudyActivity(),
    localSkillLearning:book,lifeOpportunities:{status:()=>({retainedThoughts:rows})},autonomousPlanner:{inspectLocalPractice:()=>null},
    refreshCfg:()=>{},localOwnerThoughtReadScope:()=>scope,integrationAvailable:live,accountBinding:{generation:()=>1},
    localOwnerThoughtReadiness:()=>({localLifePlansRevision:'scoped'}),cfg:{},isLocalLifeScope:live,readBody:req=>req.body,
    sendJson:(_,status,body,headers)=>({status,body,headers})
  })
  const post=(ideaRef,ip='127.0.0.1')=>handler('/api/bili-duty/local-skill-learning',{method:'POST',headers:{host:'localhost','x-dafeiyu-management-intent':'1'},
    socket:{remoteAddress:ip},body:{op:'ideaToSkill',ideaRef,title:'绘制奶蛙',goal:'练习画法',revision:book.inspect(scope).revision,localLifePlansRevision:'scoped'}})
  assert.equal((await post(ref,'10.0.0.1')).status,403)
  assert.equal((await post(retainedThoughtReference(foreign,rows[0].id))).status,409)
  rows=[]
  assert.equal((await post(ref)).status,409)
  rows=[{id:'local-idea',text:'想画奶蛙'}]
  assert.equal((await post(ref)).status,200)
  assert.equal((await post(ref)).status,409)
  assert.equal(book.inspect(scope).study.projects[0].ideaRef,ref)
})

function durableStudy(t){
  const stateDir=mkdtempSync(join(tmpdir(),'track-'))
  t.after(()=>rmSync(stateDir,{recursive:true,force:true}))
  const scope='a'.repeat(16),live=()=>true,open=()=>createLifeSkillLearning({stateDir})
  const inspect=()=>open().inspect(scope)
  const manage=body=>open().manage(scope,{revision:inspect().revision,...body},live)
  assert.ok(manage({op:'studyPermission',key:'enabled',enabled:true}).ok)
  return {scope,live,open,inspect,manage}
}

test('split detaches only a direct branch, preserves both histories and leaves the detached source paused',t=>{
  const {scope,live,open,inspect,manage}=durableStudy(t)
  const [a,b,c]=['计算','传递','信号'].map(title=>manage({op:'suggest',title,goal:'观察运算',learningTrack:'research'}).id)
  const edge=(op,targetId,sourceId)=>manage({op,targetId,sourceId})
  assert.ok(edge('merge',b,c).ok)
  const revision=inspect().revision
  assert.ok(edge('merge',a,b).ok)
  const before=inspect()
  assert.equal(edge('split',a,c).ok,false)
  assert.equal(manage({op:'split',targetId:a,sourceId:b,revision}).ok,false)
  for(const id of [a,b,c])assert.equal(manage({op:'clear',id}).ok,false)
  assert.equal(inspect().revision,before.revision)
  assert.ok(edge('split',a,b).ok)
  const get=id=>inspect().study.projects.find(p=>p.id===id)
  assert.deepEqual(get(a).mergedProjects,[])
  assert.equal(get(b).status,'paused')
  assert.equal(get(c).mergedInto,b)
  assert.deepEqual(get(b).mergedProjects,[c])
  assert.equal(edge('split',a,b).ok,false)
  assert.ok(manage({op:'resume',id:b}).ok)
  assert.ok(edge('split',b,c).ok)
  assert.deepEqual(open().studyHistory(scope,{id:c,revision:inspect().revision},live).map(r=>r.event),['split','merge','suggest'])
})

test('retained research can become a skill after an actual step without losing its journal or inventing a trial',async t=>{
  const {scope,live,open,inspect}=durableStudy(t)
  const ref='b'.repeat(16),ideas=[{ref,text:'想理解剪辑'}]
  const act=(p,ideaCandidates=ideas)=>open().offer(scope,{existingOnly:true,studyOnly:true,reviewNew:true,ideaCandidates}).study({kind:'study',...p},live)
  const draft={interestOnly:true,ideaRef:ref,learningTrack:'research',title:'了解剪辑',goal:'观察转场',newReason:'持续比较镜头'}
  const start=await act(draft)
  assert.ok(start.ok,JSON.stringify(start))
  const id=start.id
  assert.equal((await act(draft)).ok,false)
  assert.equal((await act({...draft,ideaRef:'c'.repeat(16)},[])).ok,false)
  assert.equal((await act({id,promoteSkill:true})).ok,false)
  assert.equal(open().studyLinks(scope,ideas).researchProjects.length,1)
  assert.ok((await act({id,note:'试排两个镜头',next:'再试切换'})).ok)
  assert.equal((await act({id,promoteSkill:true,note:'混合操作'})).ok,false)
  const promote=await act({id,promoteSkill:true})
  assert.ok(promote.ok,JSON.stringify(promote))
  const rows=inspect().study.projects
  assert.equal(rows.length,1)
  assert.equal(rows[0].learningTrack,'skill')
  assert.equal(rows[0].progress.attempts,1)
  assert.equal(open().studyLinks(scope,ideas).researchProjects.length,0)
  assert.deepEqual(open().studyLinks(scope,ideas).linkedStudies,[{id,title:draft.title,ideaRef:ref,learningTrack:'skill'}])
  assert.deepEqual(open().studyLinks(scope,[]).linkedStudies,[])
  assert.deepEqual(open().studyLinks('d'.repeat(16),ideas).linkedStudies,[])
})

test('only the exact current study question keeps instant origin when returning from review',async t=>{
  const {scope,live,open,inspect,manage}=durableStudy(t)
  manage({op:'suggest',title:'旧题',goal:'练习'})
  const draft={title:'观察动作',goal:'重画过程',learningTrack:'skill',fromInstant:true}
  const {question}=open().offerStudyStart(scope).interest(draft,live)
  assert.deepEqual(question,draft)
  const add=p=>open().offer(scope,{studyOnly:true,existingOnly:true,reviewNew:true,studyQuestion:question})
    .study({kind:'study',interestOnly:true,title:draft.title,goal:draft.goal,newReason:'另一个动作需要单独练习',...p},live)
  assert.equal((await add({fromInstant:true})).ok,false)
  assert.ok((await add({title:'另一个课题'})).ok)
  assert.equal(inspect().study.projects[0].fromInstant,undefined)
  assert.ok((await add({})).ok)
  assert.equal(inspect().study.projects[0].fromInstant,true)
  assert.equal(inspect().study.projects[0].learningTrack,'skill')
})

test('manual research requires an authorized current idea and prevents duplicate skill promotion',t=>{
  const {scope,live,open,inspect,manage}=durableStudy(t)
  const ideaRef='d'.repeat(16),draft={op:'ideaToResearch',title:'认识海洋',goal:'观察洋流',ideaRef}
  const propose=(body,stillCurrent=true)=>open().manage(scope,{...body,revision:inspect().revision},live,null,r=>stillCurrent&&r===ideaRef)
  assert.ok(manage({op:'studyPermission',key:'inbox',enabled:false}).ok)
  assert.equal(propose(draft).ok,false)
  assert.ok(manage({op:'studyPermission',key:'inbox',enabled:true}).ok)
  assert.equal(propose(draft,false).ok,false)
  assert.equal(propose({...draft,learningTrack:'skill'}).ok,false)
  assert.ok(propose(draft).ok)
  assert.equal(propose({...draft,op:'ideaToSkill'}).ok,false)
  const [row]=open().researchProjects(scope)
  assert.equal(row.ideaRef,ideaRef)
  assert.equal(row.attempts,0)
  assert.equal(row.origin,'owner')
  assert.equal(inspect().study.projects.length,1)
})

test('the model can classify the original expanded goal before any attempt, not another topic or a stale offer',async t=>{
  const {scope,live,open,inspect,manage}=durableStudy(t)
  const a=manage({op:'suggest',title:'绘制奶蛙',goal:'练习画出轮廓和神态'})
  const b=manage({op:'suggest',title:'潮汐',goal:'理解月球引力'})
  assert.ok(a.ok&&b.ok)
  assert.equal(open().studyLinks(scope,[]).unclassifiedCount,2)
  assert.equal(open().researchProjects(scope).length,0)
  assert.equal(manage({op:'merge',targetId:a.id,sourceId:b.id}).ok,false)
  const offer=()=>open().offer(scope,{existingOnly:true,studyOnly:true,reviewNew:true})
  const before=inspect().study.projects.find(x=>x.id===a.id)
  const stale=offer()
  assert.equal((await offer().study({kind:'study',id:999,classifyTrack:'skill'},live)).ok,false)
  assert.equal((await offer().study({kind:'study',id:a.id,classifyTrack:'skill',note:'假练习'},live)).ok,false)
  assert.equal((await offer().study({kind:'study',id:a.id,classifyTrack:'skill'},()=>false)).ok,false)
  const receipt=await offer().study({kind:'study',id:a.id,classifyTrack:'skill'},live)
  assert.ok(receipt.ok,JSON.stringify(receipt))
  const after=inspect().study.projects.find(x=>x.id===a.id)
  assert.equal(after.learningTrack,'skill')
  for(const key of ['id','title','goal','status','origin','step','progress','artifact','decision','reference','sources','ideaRef'])assert.deepEqual(after[key],before[key],key)
  assert.equal((await stale.study({kind:'study',id:b.id,classifyTrack:'research'},live)).ok,false)
  assert.ok((await offer().study({kind:'study',id:b.id,classifyTrack:'research'},live)).ok)
  assert.deepEqual(open().researchProjects(scope).map(x=>x.id),[b.id])
  assert.equal(open().studyLinks(scope,[]).unclassifiedCount,0)
  assert.equal(inspect().study.projects.length,2)
  assert.equal(open().studyHistory(scope,{id:a.id,revision:inspect().revision},live)[0].event,'setTrack')
})

test('an existing research label can be corrected to a skill candidate without a fabricated attempt',async t=>{
  const {scope,live,open,inspect,manage}=durableStudy(t)
  const {id}=manage({op:'suggest',title:'做动画',goal:'练习镜头节奏',learningTrack:'research'})
  const act=p=>open().offer(scope,{existingOnly:true,studyOnly:true}).study({kind:'study',id,...p},live)
  assert.ok((await act({classifyTrack:'skill'})).ok)
  assert.equal(inspect().study.projects[0].learningTrack,'skill')
  assert.equal(inspect().study.projects[0].progress,undefined)
  assert.equal((await act({classifyTrack:'research'})).ok,false)
})

test('classification of a pending main-session suggestion preserves the original invitation and reference',async t=>{
  const {scope,live,open,inspect,manage}=durableStudy(t)
  assert.ok(manage({op:'studyPermission',key:'inbox',enabled:true}).ok)
  const proposed=open().fromSession(scope,{title:'学习绘制奶蛙',goal:'实际练习轮廓与神态'},'希望学习绘制奶蛙',live)
  assert.ok(proposed.ok,JSON.stringify(proposed))
  const before=inspect().study.projects[0]
  assert.equal(before.decision.choice,'pending')
  const act=await open().offer(scope,{reviewNew:true,existingOnly:true,studyOnly:true}).study({kind:'study',id:before.id,classifyTrack:'skill'},live)
  assert.ok(act.ok,JSON.stringify(act))
  const after=inspect().study.projects[0]
  assert.equal(after.learningTrack,'skill')
  assert.deepEqual(after.decision,before.decision)
  assert.deepEqual(after.progress,before.progress)
  assert.equal(after.id,before.id)
  assert.equal(inspect().study.projects.length,1)
})

test('the first actual study can explicitly choose skill without waiting for mastery',t=>{
  const {scope,live,open,inspect}=durableStudy(t)
  const result=open().offerStudyStart(scope).save({title:'做动画',goal:'尝试复用镜头顺序',learningTrack:'skill',note:'实际排列三个镜头',next:'试一个新排列'},live)
  assert.ok(result.ok,JSON.stringify(result))
  const row=inspect().study.projects[0]
  assert.equal(row.learningTrack,'skill')
  assert.equal(row.progress.attempts,1)
})

test('private organizer groups only offered goals, rejects mixed batches and preserves attempts across reopen',async t=>{
  const {scope,live,open,inspect,manage}=durableStudy(t)
  const ids=[]
  for(const title of ['节奏','排练','记谱']){
    const result=await open().offer(scope,{studyOnly:true}).study({kind:'study',interestOnly:true,title,goal:'练习'+title},live)
    assert.ok(result.ok,JSON.stringify(result));ids.push(result.id)
  }
  const other=manage({op:'suggest',title:'旁题',goal:'仅供对照'}).id
  const offer=()=>open().offer(scope,{existingOnly:true,studyOnly:true,reviewNew:true})
  const group=ids.map((id,i)=>({id,track:i?'skill':'research',why:'核对原题目与目标'}))
  const act=(organize,o=offer())=>o.study({kind:'study',organize},live)
  const stale=offer(),before=inspect().revision
  for(const wrong of [{...group[1],id:other},group[0],{...group[1],track:'other'},{...group[1],why:''}]){
    assert.equal((await act([group[0],wrong])).ok,false)
    assert.equal(inspect().revision,before)
  }
  assert.equal((await act(group)).organizedCount,3)
  assert.equal(inspect().revision,before+1)
  assert.equal((await act(group,stale)).ok,false)
  for(const {id,track} of group){
    const r=inspect().study.projects.find(r=>r.id===id)
    assert.equal(r.learningTrack,track);assert.equal(r.progress,undefined);assert.ok(r.organized.why)
  }
  assert.equal(inspect().study.projects.find(r=>r.id===other).learningTrack,undefined)
  const merged=await offer().study({kind:'study',id:ids[2],merge:{sourceId:ids[1]}},live)
  assert.ok(merged.ok,JSON.stringify(merged))
})

test('open craft, existing idea link and a real private attempt remain distinct',async t=>{
  const {scope,live,open,inspect}=durableStudy(t)
  const idea={ref:'d'.repeat(16),text:'自然的声音如何影响节拍'}
  const act=(p,ideas=[idea])=>open().offer(scope,{studyOnly:true,ideaCandidates:ideas}).study({kind:'study',...p},live)
  const {id}=await act({interestOnly:true,title:'听雨',goal:'把雨声改编为节奏',learningTrack:'skill'})
  const craft={field:'拟音编排',test:'对照节拍的停顿',variation:'换成风声试一遍'}
  assert.equal((await act({id,craft:{...craft,tool:'run'}})).ok,false)
  assert.ok((await act({id,craft})).ok)
  assert.equal((await act({id,linkIdea:idea.ref},[])).ok,false)
  assert.ok((await act({id,linkIdea:idea.ref})).ok)
  assert.equal(inspect().study.projects[0].progress,undefined)
  assert.ok((await act({id,note:'写了一个节奏',method:'用间隔标注停顿',next:'听风',work:{name:'屋檐',body:'滴、滴答、滴'}})).ok)
  const r=inspect().study.projects[0]
  assert.deepEqual(r.craft,craft);assert.equal(r.ideaRef,idea.ref);assert.equal(r.progress.attempts,1)
  assert.equal(r.artifact.version,1)
})
