import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,mkdirSync,writeFileSync,readFileSync,existsSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createLifeMemoryGateway} from '../lib/life-memory-gateway.mjs'
import {createHash} from 'node:crypto'
import {createLifeOpportunities,RETAINED_THOUGHT_BACKUP_FILE} from '../lib/life-opportunities.mjs'
import {createEmotionalState} from '../lib/emotional-state.mjs'
import {preparePrivateLifeEvent} from '../lib/life-private-policy.mjs'
import {createBackup,createLifeMemoryBackup,createLifeMemoryBackupWithProgress,inspectLifeMemoryBackup,restoreBackupFiles,restoreLifeMemoryBackup,validateBackup,portableDisasterPlan} from '../lib/data-backup.mjs'

const at=Date.parse('2026-11-01T00:00:00Z')
const fixture=()=>{
 const root=mkdtempSync(join(tmpdir(),'dsh-private-backup-'))
 const memory=createLifeMemoryGateway({dataDir:root,getConfig:()=>({}),now:()=>at})
 const event=preparePrivateLifeEvent({source:'owner-dm',role:'owner',uid:'123',eventId:'m1',text:'我今天累了，想轻松聊天',semanticSummary:'对方希望当下进行轻松交流；应尊重这一交流选择。',at})
 memory.recordEvents([event]);memory.recordPrivateInsights([{sourceKey:event.key,visibility:event.visibility,subjectUid:event.subjectUid,
  text:'我发现尊重对方明确表达的交流节奏很重要，以后我会更耐心地交流'}])
 return {root,memory,event}
}
test('通用可携带备份不包含私密人生经历、私密候选或私密认识；明确的独立人生记忆备份才包含',()=>{
 const {root,memory,event}=fixture()
 try{
  const portable=createBackup({root,config:{},sqlite:{}})
  assert.equal(portable.files['life-memory/private-insights.json'],undefined)
  assert.equal(JSON.parse(portable.files['life-memory/episodic.json']).episodes.filter(e=>e.kind==='private-social').length,0)
  for(const [key,value] of Object.entries(portable.files))if(key.startsWith('life-memory/'))assert.doesNotMatch(value,/私密交流|owner-private|friend-private|主人私信/)
  const explicit=createLifeMemoryBackup(root)
  assert.ok(explicit.files['life-memory/private-insights.json'])
  assert.ok(JSON.parse(explicit.files['life-memory/episodic.json']).episodes.some(e=>e.kind==='private-social'))
 }finally{memory.close();rmSync(root,{recursive:true,force:true})}
})

test('导入通用备份不会把本机私密可衰减经历误删除或复活',()=>{
 const {root,memory}=fixture()
 try{
  const portable=createBackup({root,config:{},sqlite:{}})
  restoreBackupFiles(root,portable)
  assert.equal(memory.recall({query:'轻松',domain:'main-session',role:'owner'}).length,1)
  assert.equal(memory.privateInsights({domain:'main-session',role:'owner',query:'尊重'}).length,1)
 }finally{memory.close();rmSync(root,{recursive:true,force:true})}
})


test('dev117 private reflection and mood idempotency receipts survive an explicit private-memory backup',()=>{
 const source=mkdtempSync(join(tmpdir(),'dsh-private-backup-receipts-')),target=mkdtempSync(join(tmpdir(),'dsh-private-restore-receipts-'))
 const account='a'.repeat(16),reflectionKey='pr-'+'b'.repeat(64)+'-0',eventKey='c'.repeat(32)
 const memory=createLifeMemoryGateway({dataDir:source,getConfig:()=>({}),now:()=>at,getAccountTag:()=>account})
 const event=preparePrivateLifeEvent({source:'owner-dm',role:'owner',uid:'123',accountTag:account,eventId:'receipt-backup',text:'我今天累了，想轻松聊天',semanticSummary:'对方希望当下进行轻松交流；应尊重这一交流选择。',at})
 try{
  memory.recordEvents([event]);memory.recordPrivateInsights([{sourceKey:event.key,visibility:event.visibility,subjectUid:event.subjectUid,
   text:'我发现尊重对方明确表达的交流节奏很重要，以后我会更耐心地交流',reflectionKey}])
  const emotion=createEmotionalState({dataDir:source,now:()=>at});emotion.update({mood:'warm',intensity:2,source:'life-reflection',eventKey})
  const backup=createLifeMemoryBackup(source)
  assert.equal(JSON.parse(backup.files['life-memory/private-insights.json']).rows[0].reflectionKey,reflectionKey)
  assert.ok(JSON.parse(backup.files['life-memory/emotional-state.json']).appliedEventKeys.includes(eventKey))
  restoreLifeMemoryBackup(target,backup)
  const restoredEmotion=createEmotionalState({dataDir:target,now:()=>at+1000})
  assert.equal(restoredEmotion.update({mood:'sad',intensity:3,source:'life-reflection',eventKey}).duplicate,true)
  const restoredMemory=createLifeMemoryGateway({dataDir:target,getConfig:()=>({}),now:()=>at,getAccountTag:()=>account})
  try{assert.equal(restoredMemory.privateInsights({domain:'main-session',role:'owner',query:'交流'}).length,1)}finally{restoredMemory.close()}
 }finally{memory.close();rmSync(source,{recursive:true,force:true});rmSync(target,{recursive:true,force:true})}
})

test('released private recognition survives explicit cold backup without exposing it in portable business backup',()=>{
 const source=mkdtempSync(join(tmpdir(),'dsh-recognition-release-source-')),target=mkdtempSync(join(tmpdir(),'dsh-recognition-release-target-'))
 const account='a'.repeat(16),cfg=()=>({mainSessionMemoryEnabled:true}),key='pr-'+'e'.repeat(64)+'-0'
 const memory=createLifeMemoryGateway({dataDir:source,getConfig:cfg,now:()=>at,getAccountTag:()=>account})
 try{
  const event=preparePrivateLifeEvent({source:'owner-session',role:'owner',accountTag:account,eventId:'release-backup',text:'一起讨论交流方法',semanticSummary:'我和主人交流过如何耐心理解不同想法。',at})
  assert.equal(memory.recordEvents([event]).added,1)
  const item={sourceKey:event.key,evidenceKeys:[event.key],visibility:event.visibility,subjectUid:event.subjectUid,text:'我认识到耐心理解他人的想法十分重要。',reflectionKey:key}
  memory.recordPrivateInsights([item])
  const row=memory.ownerInnerRecognitionContext({accountTag:account})[0]
  assert.equal(memory.updateOwnerRecognition({accountTag:account,id:row.id,proof:row.proof,op:'release',isCurrent:()=>true}).ok,true)
  assert.equal(createBackup({root:source,config:{},sqlite:{}}).files['life-memory/private-insights.json'],undefined)
  const backup=createLifeMemoryBackup(source)
  assert.equal(JSON.parse(backup.files['life-memory/private-insights.json']).schema,2)
  restoreLifeMemoryBackup(target,backup)
  const restored=createLifeMemoryGateway({dataDir:target,getConfig:cfg,now:()=>at,getAccountTag:()=>account})
  try{assert.deepEqual(restored.ownerInnerRecognitionContext({accountTag:account}),[]);assert.equal(restored.recordPrivateInsights([item]).added,0);assert.deepEqual(restored.privateInsightCandidates({domain:'main-session',role:'owner'}),[])}finally{restored.close()}
 }finally{memory.close();rmSync(source,{recursive:true,force:true});rmSync(target,{recursive:true,force:true})}
})

test('A6 existing independent backup includes only exact scoped private thoughts, restores fresh roots and preserves current choices',async()=>{
 const {root,memory}=fixture(),target=mkdtempSync(join(tmpdir(),'dsh-thought-backup-target-')),scope='a'.repeat(16),other='b'.repeat(16)
 const ledger=(dir,tag=scope)=>createLifeOpportunities({stateDir:dir,getCredential:()=>null,getAccountTag:()=>tag,getThoughtScope:()=>tag,now:()=>at})
 const name=RETAINED_THOUGHT_BACKUP_FILE,oldText='想了解不同种类的纸飞机',newText='我现在想研究不同的气流'
 const sha=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex')
 try{
  const source=ledger(root),foreign=ledger(root,other)
  assert.ok(source.updateThoughts({accountTag:scope,offered:[],updates:[{op:'retain',text:oldText}],isCurrent:()=>true}).ok)
  assert.ok(foreign.updateThoughts({accountTag:other,offered:[],updates:[{op:'retain',text:'另一个作用域的合成想法'}],isCurrent:()=>true}).ok)
  const rows=source.retainedThoughts(scope),foreignRows=foreign.retainedThoughts(other)
  const ledgerPath=join(root,'life-opportunities',scope+'.json'),raw=JSON.parse(readFileSync(ledgerPath,'utf8'))
  // A technical receipt is not a thought. The source ledger must not travel.
  raw.intentions=[{id:'forbidden-pending-transaction',status:'review',episodeStatus:'review',goal:'不得进入便携想法备份'}]
  raw.decisions=[{id:'forbidden-activity-receipt'}];writeFileSync(ledgerPath,JSON.stringify(raw))
  const original=readFileSync(ledgerPath,'utf8')
  const ordinary=createBackup({root,config:{}})
  assert.equal(ordinary.files[name],undefined);assert.ok(!JSON.stringify(ordinary).includes(oldText))
  const backup=createLifeMemoryBackup(root),progressBackup=await createLifeMemoryBackupWithProgress(root,()=>{})
  assert.equal(backup.files[name],progressBackup.files[name])
  assert.equal(inspectLifeMemoryBackup(backup).retainedThoughtsIncluded,true)
  assert.equal(inspectLifeMemoryBackup(backup).retainedThoughtsCount,2)
  assert.deepEqual(JSON.parse(backup.files[name]),{version:1,scopes:[{accountTag:scope,thoughts:rows},{accountTag:other,thoughts:foreignRows}]})
  assert.equal(readFileSync(ledgerPath,'utf8'),original)
  assert.equal(Object.keys(backup.files).some(k=>k.startsWith('life-opportunities/')),false)
  assert.ok(!JSON.stringify(backup).includes('forbidden-pending-transaction')&&!JSON.stringify(backup).includes('forbidden-activity-receipt'))
  assert.ok(backup.files['life-memory/private-insights.json'])
  restoreLifeMemoryBackup(target,backup)
  const restored=ledger(target)
  assert.deepEqual(restored.retainedThoughts(scope),rows)
  assert.deepEqual(ledger(target,other).retainedThoughts(other),foreignRows)
  assert.equal(restored.retainedThoughts(other),null)
  assert.equal(existsSync(join(target,name)),false)
  const installed=JSON.parse(readFileSync(join(target,'life-opportunities',scope+'.json'),'utf8'))
  for(const key of ['intentions','decisions','cueFailures','visualReads'])assert.deepEqual(installed[key],[])
  assert.ok(restored.updateThoughts({accountTag:scope,offered:rows,updates:[{op:'revise',id:rows[0].id,text:newText}],isCurrent:()=>true}).ok)
  assert.ok(ledger(target,other).updateThoughts({accountTag:other,offered:foreignRows,updates:[{op:'release',id:foreignRows[0].id}],isCurrent:()=>true}).ok)
  const now=restored.retainedThoughts(scope)
  restoreLifeMemoryBackup(target,backup)
  assert.deepEqual(restored.retainedThoughts(scope),now);assert.deepEqual(ledger(target,other).retainedThoughts(other),[])
  const old=structuredClone(backup);delete old.files[name];delete old.hashes[name]
  assert.equal(inspectLifeMemoryBackup(old).retainedThoughtsIncluded,false)
  restoreLifeMemoryBackup(target,old);assert.deepEqual(restored.retainedThoughts(scope),now);assert.deepEqual(ledger(target,other).retainedThoughts(other),[])
  const contaminated=structuredClone(ordinary);contaminated.files[name]=backup.files[name];contaminated.manifest.files[name]=sha(backup.files[name])
  assert.throws(()=>validateBackup(contaminated),/仅属于独立人生记忆/)
  for(const mutate of [x=>x.scopes[0].thoughts[0].action='send',x=>x.scopes[0].accountTag='../escape',x=>x.scopes.push(x.scopes[0]),x=>x.scopes[0].thoughts.push(x.scopes[0].thoughts[0]),x=>x.scopes[0].thoughts[0].updatedAt=0]){
   const corrupt=structuredClone(backup),value=JSON.parse(corrupt.files[name]);mutate(value);corrupt.files[name]=JSON.stringify(value);corrupt.hashes[name]=sha(corrupt.files[name])
   assert.throws(()=>inspectLifeMemoryBackup(corrupt),/自主想法/)
   assert.throws(()=>restoreLifeMemoryBackup(target,corrupt),/自主想法/)
   assert.deepEqual(restored.retainedThoughts(scope),now)
  }
  const plan=portableDisasterPlan(null,backup);assert.equal(plan.active[name],undefined);assert.deepEqual(JSON.parse(plan.active['life-opportunities/'+scope+'.json']).thoughts,rows)
 }finally{memory.close();rmSync(root,{recursive:true,force:true});rmSync(target,{recursive:true,force:true})}
})

test('A7 ordinary backup restore preserves a restricted live revision and does not revive its released original',async()=>{
 const {root,memory}=fixture()
 const {createLongTermMemory}=await import('../lib/long-term-memory.mjs')
 const accountTag='a'.repeat(16),config=()=>({mainSessionMemoryEnabled:true,mainSessionId:'main'})
 const long=createLongTermMemory({dataDir:root,getConfig:config,defineTool:x=>x})
 const text='我逐渐理解安静观察本身也有意义。',secret='我想起合成私人展览蓝瓷窗和没有公开的安排。'
 try{
  const add=long.addReflectedMemories([{text,sourceKey:'life-reflection:fixture-source',candidateIds:['c-abc123'],kind:'recognition',reflectionContinuity:{kind:'recognition',accountTag}}])
  assert.equal(add.added,1)
  const id=add.rows[0].id,old=createBackup({root,config:{}})
  assert.equal(long.updateRecognition({accountTag,id,op:'revise',text:secret,isCurrent:()=>true}).ok,true)
  const portable=createBackup({root,config:{}})
  assert.ok(!JSON.stringify(portable).includes(secret))
  assert.ok(JSON.stringify(createLifeMemoryBackup(root)).includes(secret))
  memory.close()
  restoreBackupFiles(root,portable)
  assert.equal(long.activeRecognitions()[0].text,secret)
  assert.ok(!long.activeMemories().some(row=>row.id===id))
  restoreBackupFiles(root,old)
  assert.equal(long.activeRecognitions()[0].text,secret)
  assert.equal(long.updateRecognition({accountTag,id,op:'release',isCurrent:()=>true}).ok,true)
  restoreBackupFiles(root,old)
  assert.deepEqual(long.activeRecognitions(),[])
  assert.equal(long.list().find(row=>row.id===id).text,secret)
 }finally{memory.close();rmSync(root,{recursive:true,force:true})}
})

test('A7 ordinary backup and legacy import cannot resurrect a restricted reflection under a different row ID',async()=>{
 const root=mkdtempSync(join(tmpdir(),'dsh-revision-live-')),oldRoot=mkdtempSync(join(tmpdir(),'dsh-revision-old-'))
 const {createLongTermMemory}=await import('../lib/long-term-memory.mjs')
 const accountTag='a'.repeat(16),getConfig=()=>({mainSessionMemoryEnabled:true,mainSessionId:'main'})
 const live=createLongTermMemory({dataDir:root,dshHome:oldRoot,getConfig,defineTool:x=>x})
 const old=createLongTermMemory({dataDir:oldRoot,getConfig,defineTool:x=>x})
 const item={text:'我逐渐理解耐心观察海岸本身也有意义。',sourceKey:'life-reflection:fixture-exact-origin',candidateIds:['c-abc123'],kind:'recognition',reflectionContinuity:{kind:'recognition',accountTag}}
 try{
  const local=live.addReflectedMemories([item]).rows[0]
  const alias=old.addReflectedMemories([item]).rows[0]
  const other=old.addReflectedMemories([{...item,text:'我认为持续比较不同画面很有意思。',sourceKey:'life-reflection:fixture-unrelated'}]).rows[0]
  assert.notEqual(local.id,alias.id)
  const snapshot=createBackup({root:oldRoot,config:{}})
  const secret='私下合成认识：我想起尚未公开的蓝瓷窗安排。'
  assert.equal(live.updateRecognition({accountTag,id:local.id,op:'revise',text:secret,isCurrent:()=>true}).ok,true)
  restoreBackupFiles(root,snapshot)
  assert.equal(live.activeRecognitions().find(x=>x.id===local.id).text,secret)
  assert.equal(live.list().some(x=>x.id===alias.id),false)
  assert.equal(live.activeMemories().some(x=>x.id===other.id),true)
  assert.equal(live.updateRecognition({accountTag,id:local.id,op:'release',isCurrent:()=>true}).ok,true)
  assert.equal(live.remove(local.id),true)
  restoreBackupFiles(root,snapshot)
  assert.equal(live.list().some(x=>x.id===alias.id||x.id===local.id),false)
  const authority=JSON.parse(createLifeMemoryBackup(root).files['long-term-memory/dafeiyu.json'])
  assert.equal(authority.deleted.find(x=>x.id===local.id).text,secret)
  assert.equal(old.remove(alias.id),true)
  restoreBackupFiles(root,createBackup({root:oldRoot,config:{}}))
  const restored=JSON.parse(createLifeMemoryBackup(root).files['long-term-memory/dafeiyu.json'])
  assert.equal(restored.deleted.some(x=>x.id===alias.id),false)
  assert.equal(restored.deleted.find(x=>x.id===local.id).text,secret)
  const dir=join(oldRoot,'fish-memory');mkdirSync(dir)
  const file=join(dir,'main.json'),oldRows=JSON.parse(snapshot.files['long-term-memory/dafeiyu.json']).memories
  const legacy=JSON.stringify({memories:oldRows})
  writeFileSync(file,legacy)
  assert.equal(live.importExternal().added,0)
  assert.equal(live.activeMemories().some(x=>x.sourceKey===item.sourceKey),false)
  assert.equal(readFileSync(file,'utf8'),legacy)
  const privateSource=JSON.stringify({memories:[authority.deleted.find(x=>x.id===local.id)]})
  writeFileSync(file,privateSource)
  assert.equal(live.importExternal().ok,false)
  assert.equal(readFileSync(file,'utf8'),privateSource)
  assert.equal(live.activeMemories().some(x=>x.sourceKey===item.sourceKey),false)
 }finally{rmSync(root,{recursive:true,force:true});rmSync(oldRoot,{recursive:true,force:true})}
})

test('合法长期想法由账本和明确生命周期提交决定，读取不改写、日期或身份不筛除',()=>{
 const root=mkdtempSync(join(tmpdir(),'dsh-thought-authority-'))
 try{
  const scopes=['a'.repeat(16),'b'.repeat(16)]
  let account=scopes[0]
  const service=createLifeOpportunities({stateDir:root,getAccountTag:()=>account,getCredential:()=>null,now:()=>at})
  mkdirSync(join(root,'life-opportunities'),{recursive:true})
  for(const scope of scopes){
   const records=[{id:'11111111-1111-4111-8111-111111111111',text:'以后想看看不同的叶片形状',createdAt:at-90*86400000,updatedAt:at-80*86400000},
    {id:'22222222-2222-4222-8222-222222222222',text:'想比较不同纸张的折痕',createdAt:at-1000,updatedAt:at-1000}]
   const path=join(root,'life-opportunities',scope+'.json')
   const raw=JSON.stringify({version:3,decisions:[],thoughts:records})
   writeFileSync(path,raw);account=scope
   assert.deepEqual(service.retainedThoughts(scope),records)
   assert.equal(service.hasRetainedThoughts(scope),true)
   assert.deepEqual(service.status({localOnly:true}).retainedThoughts,records)
   assert.equal(readFileSync(path,'utf8'),raw)
   const update=(offered,updates)=>service.updateThoughts({accountTag:scope,offered,updates,isCurrent:()=>true})
   assert.equal(update([], [{op:'retain',text:records[0].text}]).changed,0)
   assert.equal(update([], [{op:'release',id:records[0].id}]).ok,false)
   assert.equal(readFileSync(path,'utf8'),raw)
   assert.equal(update(records,[{op:'release',id:records[0].id}]).changed,1)
   assert.deepEqual(service.retainedThoughts(scope),[records[1]])
   assert.equal(service.retainedThoughts(scopes.find(x=>x!==scope)),null)
  }
 }finally{rmSync(root,{recursive:true,force:true})}
})
