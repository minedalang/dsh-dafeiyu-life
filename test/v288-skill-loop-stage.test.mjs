import test from 'node:test'
import assert from 'node:assert/strict'
import {learningStage} from '../lib/life-study.mjs'

test('skill learning stage is a read-only projection of verified ledger evidence',()=>{
  assert.deepEqual(learningStage({status:'active',decision:{choice:'pending'},sources:[]}),{
    code:'decide',label:'等待自主决定',next:'接受、调整、延期或放下'})
  assert.deepEqual(learningStage({status:'active',sources:[{title:'公开摘要'}]}),{
    code:'research',label:'资料已收集',next:'做一次可检查的尝试'})
  assert.deepEqual(learningStage({status:'active',progress:{attempts:1,checks:0},step:{note:'试了一次',next:'换一个条件',review:'发现边界'},sources:[]}),{
    code:'reviewed',label:'已尝试并复盘',next:'换一个条件'})
  assert.deepEqual(learningStage({status:'active',progress:{attempts:1,checks:0},step:{note:'试了一次',next:'再试一次'},sources:[]}),{
    code:'practiced',label:'已有尝试',next:'再试一次',attempts:1,checks:0})
})

test('paused, shelved, recall and unreadable records keep distinct user-visible stages',()=>{
  assert.equal(learningStage({status:'paused'}).code,'paused')
  assert.equal(learningStage({status:'shelved',revisit:true}).code,'shelved')
  assert.equal(learningStage({status:'active',quiz:{question:'?'}}).code,'recall')
  assert.equal(learningStage({unreadable:true}).code,'unreadable')
})

test('检索失败、私人看图和已完成的操作都不写共享身份记忆',async()=>{
 const {readFileSync}=await import('node:fs')
 const {runInNewContext}=await import('node:vm')
 const src=readFileSync(new URL('../index.js',import.meta.url),'utf8')
 const entries=[]
 const record=runInNewContext('({'+src.slice(src.indexOf('    onStudyActivity:'),src.indexOf('    canInspectOwner:'))+'})',
   {longTermMemory:{recordAutonomousActivity:e=>entries.push(e)}}).onStudyActivity
 const apply=entry=>record({scope:'fixture',proposal:{},entry,result:{ok:true,revision:1,number:1}})
 for(const status of ['private','unavailable','empty','deferred','busy','duplicate','declined'])apply({event:'research',lookup:{provider:'web',status}})
 apply({event:'cancelProcessing'})
 apply({event:'research',lookup:{provider:'processWork',status:'deferred'},processingPreview:{body:'尚未保存'}})
 assert.equal(entries.length,0)
 apply({event:'prepare',pictureNote:{features:'不应泄露'}})
 apply({event:'research',lookup:{status:'received',provider:'web'}})
 apply({event:'learn'})
 assert.equal(entries.length,0)
})

test('自主练习与复测只留在原工作台，重放不产生身份事件',async t=>{
 const {mkdtempSync,rmSync,readFileSync}=await import('node:fs')
 const {tmpdir}=await import('node:os'),{join}=await import('node:path')
 const {runInNewContext}=await import('node:vm')
 const {createLongTermMemory}=await import('../lib/long-term-memory.mjs')
 const {createLifeSkillLearning}=await import('../lib/life-skill-learning.mjs')
 const dataDir=mkdtempSync(join(tmpdir(),'practice-memory-')),scope='a'.repeat(16),live=()=>true
 t.after(()=>rmSync(dataDir,{recursive:true,force:true}))
 const open=()=>createLongTermMemory({dataDir,dshHome:dataDir,getConfig:()=>({mainSessionId:'main'}),defineTool:x=>x})
 const src=readFileSync(new URL('../index.js',import.meta.url),'utf8')
 const record=runInNewContext('({'+src.slice(src.indexOf('    onStudyActivity:'),src.indexOf('    canInspectOwner:'))+'})',{longTermMemory:open()}).onStudyActivity
 const events=[]
 const book=createLifeSkillLearning({stateDir:dataDir,onStudyActivity:e=>{events.push(e);return record(e)}})
 assert.ok(book.manage(scope,{op:'studyPermission',key:'enabled',revision:0,enabled:true},live).ok)
 const q={title:'我的私下题目',goal:'怎么写一段有景深的文字'}
 const result=book.offerStudyStart(scope).save({...q,note:'梅花',next:'换个季节',method:'先用近景',check:{required:['行舟']}},live)
 assert.equal(result.ok,true);assert.equal(result.memory,'not-attempted')
 assert.equal(record(events[0]),'not-attempted')
 assert.ok((await book.offer(scope).study({kind:'study',id:result.id,revise:true,note:'梅花后有行舟',method:'加入远景',review:'有前后层次',next:'换个场景'},live)).ok)
 assert.deepEqual(open().list('',10),[])
 const restarted=createLifeSkillLearning({stateDir:dataDir})
 const entries=restarted.studyHistory(scope,{id:result.id,revision:restarted.inspect(scope).revision},live)
 assert.equal(entries.length,2)
 assert.equal(entries[0].step.textCheck.passed,true)
 assert.equal(entries[1].step.textCheck.passed,false)
 assert.equal(entries[0].progress.revisions,1)
 assert.equal(open().activeMemories().length,0)
})

test('未练习的兴趣不会污染尝试统计；旧课题头已有步骤至少能证明一次尝试',async()=>{
 const {recordedStudyAttempts}=await import('../lib/life-study.mjs')
 assert.equal(recordedStudyAttempts({status:'active'}),0)
 const legacy={status:'active',step:{note:'实际观察',next:'换个材料'}}
 assert.equal(recordedStudyAttempts(legacy),1)
 assert.equal(learningStage(legacy).attempts,1)
 assert.equal(recordedStudyAttempts({...legacy,progress:{attempts:5}}),5)
 // A retained route or pending image is not a practice receipt.
 assert.equal(recordedStudyAttempts({routine:{method:'旧方法'},frames:[{}]}),0)
})

test('重启恢复课题历程，暂停、重开及只放下均不能复制上一次的练习回执',async t=>{
 const {mkdtempSync,rmSync}=await import('node:fs')
 const {tmpdir}=await import('node:os'),{join}=await import('node:path')
 const {createLifeSkillLearning}=await import('../lib/life-skill-learning.mjs')
 const stateDir=mkdtempSync(join(tmpdir(),'life-study-activity-')),scope='a'.repeat(16),live=()=>true
 t.after(()=>rmSync(stateDir,{recursive:true,force:true}))
 const open=()=>createLifeSkillLearning({stateDir})
 const rev=()=>open().inspect(scope).revision
 const manage=x=>open().manage(scope,{...x,revision:rev()},live)
 assert.ok(manage({op:'studyPermission',key:'enabled',enabled:true}).ok)
 const {id}=open().offerStudyStart(scope).save({title:'近景与远景',goal:'尝试用对照表达景深',note:'梅花',method:'安排近景',next:'换季节',check:{required:['行舟']}},live)
 const first=rev()
 assert.ok(manage({id,op:'pause'}).ok)
 const history=()=>open().studyHistory(scope,{id,revision:rev()},live)
 assert.equal(history()[0].activity.stage,'paused')
 assert.throws(()=>open().studyHistory(scope,{id,revision:first},live))
 assert.throws(()=>open().studyHistory(scope,{id,revision:rev()},()=>false))
 assert.ok(manage({id,op:'resume'}).ok)
 assert.ok((await open().offer(scope).study({kind:'study',id,revise:true,note:'梅花后有行舟',method:'加入远景',review:'有前后层次',next:'换个场景'},live)).ok)
 assert.ok((await open().offer(scope).study({kind:'study',id,shelve:true},live)).ok)
 const rows=history(),receipts=rows.map(r=>r.activity)
 assert.deepEqual(rows.map(r=>r.event),['shelve','learn','resume','pause','learn'])
 assert.deepEqual(receipts.map(r=>r.attempt),[false,true,false,false,true])
 assert.deepEqual(receipts.map(r=>r.attempts),[2,2,1,1,1])
 assert.deepEqual(receipts.map(r=>r.outcome),['none','passed','none','none','retry'])
 assert.equal(receipts.at(-1).first,true)
 assert.equal(receipts[0].stage,'shelved')
 assert.doesNotMatch(JSON.stringify(receipts),/梅花|远景|行舟|换季节/)
 assert.throws(()=>open().studyHistory('b'.repeat(16),{id,revision:0},live))
})
