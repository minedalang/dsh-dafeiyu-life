import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,readdirSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {createLifeSkillLearning} from '../lib/life-skill-learning.mjs'
import {createLongTermMemory,__test} from '../lib/long-term-memory.mjs'
import {createEmbeddingMemoryIndex} from '../lib/embedding-memory-index.mjs'
import {privateCognitionContext} from '../lib/life-cognition-bridge.mjs'

const scope='c'.repeat(16),live=()=>true
const dir=t=>{
 const root=mkdtempSync(join(tmpdir(),'study-recall-'))
 t.after(()=>rmSync(root,{recursive:true,force:true}))
 return root
}
const manage=(book,body)=>book.manage(scope,{...body,revision:book.inspect(scope).revision},live)
const study=(book,id,body)=>book.offer(scope).study({kind:'study',id,...body},live)

test('自动活动回执隔离可逆，同文手工事件与非学习活动保留，备份恢复不复活',t=>{
 const dataDir=dir(t)
 const open=()=>createLongTermMemory({dataDir,dshHome:dataDir,getConfig:()=>({mainSessionId:'main'}),defineTool:x=>x})
 const original=open()
 const texts=['查询资料','准备检索词','完成练习'].map(x=>'自主技能学习：'+x+'。')
 assert.ok(original.addManual(texts[0]).ok)
 const backup=original.exportBackup(),row=backup.memory.memories[0]
 const copies=texts.map((text,i)=>({...row,id:'auto'+i,text,source:'autonomous-life',sourceKey:'life-study:'+scope+':3:'+i+':learn'}))
 backup.memory.memories.push(...copies,{...row,text:'我今天在海边看了日落。',id:'event',source:'autonomous-life',sourceKey:'life-other'})
 original.restoreBackup(backup)
 const m=open()
 assert.equal(m.status().count,2)
 assert.equal(m.status().archivedStudyReceipts,3)
 assert.equal(m.list().length,2)
 assert.equal(m.list('查询资料')[0].source,'owner-manual')
 assert.equal(m.listForVisualization().length,2)
 assert.equal(m.activeMemories().length,2)
 assert.equal(m.exportBackup().memory.memories.length,5)
 assert.equal(m.recordAutonomousActivity(copies[0]).ok,false)
 assert.ok(__test.recall(m.exportBackup().memory,'完成练习').selected.every(x=>!x.id?.startsWith('auto')))
 assert.ok(m.remove(row.id))
 assert.equal(open().list('查询资料').length,0)
})

test('初练没有方法也能私下回想，重启跨日保留首练时间，暂停失效且不外发',async t=>{
 const stateDir=dir(t)
 let at=Date.UTC(2026,9,22)
 const open=()=>createLifeSkillLearning({stateDir,now:()=>at})
 const book=open(),read=(query,opts)=>open().skillRecall(scope,query,live,opts)
 assert.ok(book.inspect(scope).works.every(w=>w.enabled))
 const settings=book.inspect(scope).study
 for(const key of ['enabled','internet','web','bili','library','inbox','sessionImages','subjects','sketch','visualRecognition','visualPractice','ownerVision','archive','processSelf'])
   assert.equal(settings[key],true,key)
 const {id}=book.offerStudyStart(scope).save({title:'听雨辨音',goal:'分辨石板与屋檐',note:'记下间隔',next:'换一处再听'},live)
 const cards=read('听雨辨音',{owner:true})
 assert.match(cards[0].summary,/实际尝试 1 次.*首次尝试 2026-10-22.*尚未记录方法/)
 assert.equal(read('没有命中',{owner:true,browseStudy:true}).length,1)
 assert.deepEqual(read('没有命中',{browseStudy:true}),[])
 assert.doesNotMatch(JSON.stringify(cards),/记下间隔|practiceRef/)
 at+=86400000
 assert.ok((await study(book,id,{note:'这次在树下',next:'对照记录',method:'先听后记',review:'仍然容易混淆',work:{name:'对照稿',body:'试验结果'}})).ok)
 const updated=read('对照稿')
 assert.match(updated[0].summary,/2 次.*2026-10-22.*2026-10-23.*对照稿.*先听后记.*仍然容易混淆/)
 assert.equal(cards.validateRecall(),false)
 for(const channel of ['comment','dm'])assert.deepEqual(read('先听后记',{publicOnly:true,channel}),[])
 assert.ok(manage(book,{op:'pause',id}).ok)
 assert.equal(updated.validateRecall(),false)
 assert.deepEqual(read('听雨辨音'),[])
})

test('临时语义排序连接主人、独处和视觉线索，撤销纠正后失效，不写入长期索引',async t=>{
 const stateDir=dir(t),seen=[]
 const provider={
   async embedDocuments(texts){seen.push(...texts);return texts.map(x=>x.includes('蓝发')?[0,1]:[1,0])},
   async embedQuery(q){return q==='精简表达'?[1,0]:[0,1]}
 }
 const index=createEmbeddingMemoryIndex({dataDir:stateDir,provider,dimension:2})
 const book=createLifeSkillLearning({stateDir,rankPrivate:index.rankTransient})
 const topic=book.offerStudyStart(scope).save({title:'短句写作',goal:'控制长度',note:'草稿不能进入索引',next:'朗读'},live)
 assert.ok(topic.ok)
 const reference={label:'潮汐',edition:'雨季版',features:'蓝发少女，鱼形发卡',aliases:['汐酱']}
 const {id}=manage(book,{op:'suggest',title:'人物练习',goal:'熟悉外观',reference})
 const q='精简表达',alias='海蓝色的头发，佩戴小鱼样式的饰品'
 const options={owner:true,hints:await book.recallHints(scope,q,live,{owner:true})}
 const owner=book.skillRecall(scope,q,live,options)
 assert.match(owner[0].summary,/语义相近.*短句写作/)
 assert.equal(owner[0].practice,undefined)
 assert.deepEqual(book.skillRecall(scope,q,live,{...options,publicOnly:true,channel:'comment'}),[])
 const hints=await book.recallHints(scope,q,live)
 const context=privateCognitionContext({current:live,culture:[],roles:book.characterRecall(scope,q,live,{owner:false,hints}),skills:book.skillRecall(scope,q,live,{hints})})
 assert.ok(context.rows.some(x=>x.summary===owner[0].summary))
 const role=book.characterRecall(scope,alias,live,{hints:await book.recallHints(scope,alias,live)})
 assert.match(role[0].summary,/身份未定.*潮汐/)
 const scenes=[{source:'画面',note:alias}]
 const scene=book.sceneRecall(scope,scenes,live,{hints:await book.recallHints(scope,'',live,{scenes})})
 assert.equal(scene.rows[0].candidates[0].label,'潮汐')
 assert.match(scene.rows[0].candidates[0].hint,/身份未定/)
 assert.doesNotMatch(JSON.stringify(seen),/草稿不能进入索引|local-workbench/)
 assert.deepEqual(readdirSync(stateDir),['local-workbench'])
 assert.ok(manage(book,{op:'guide',id,term:'',guidance:'',reference:{label:'新名字',features:'红色小帽'}}).ok)
 assert.equal(scene.isCurrent(),false)
 assert.equal(role.validateRecall(),false)
 assert.equal(context.isCurrent(),false)
 assert.deepEqual(book.characterRecall(scope,'汐酱',live),[])
 assert.deepEqual(book.skillRecall('d'.repeat(16),q,live,options),[])
})

test('语义运行时失败、无效向量或运行期间撤权时不产生猜测',async t=>{
 const stateDir=dir(t)
 let mode='error',allowed=true
 const provider={embedQuery:async()=>[0,1],embedDocuments:async()=>{
   if(mode==='error')throw Error('offline')
   if(mode==='invalid')return [[NaN,1]]
   allowed=false
   return [[0,1]]
 }}
 const book=createLifeSkillLearning({stateDir,rankPrivate:createEmbeddingMemoryIndex({dataDir:stateDir,provider,dimension:2}).rankTransient})
 book.offerStudyStart(scope).save({title:'短句写作',goal:'篇幅',note:'一次尝试',next:'继续'},live)
 for(mode of ['error','invalid','revoke']){
   const hints=await book.recallHints(scope,'精简表达',()=>allowed)
   assert.equal(hints,undefined)
   assert.deepEqual(book.skillRecall(scope,'精简表达',live,{hints}),[])
   assert.equal(book.skillRecall(scope,'短句写作',live).length,1)
 }
})

test('只有文字的已审核角色也能在场景中按别名提供线索，撤回和视觉关闭立即生效',async t=>{
 const {createInteractionMemeLookup}=await import('../lib/interaction-meme-memory.mjs')
 const {writeFileSync}=await import('node:fs')
 const stateDir=dir(t)
 writeFileSync(join(stateDir,'meme-memory.sqlite3'),'fixture')
 const lookup=createInteractionMemeLookup({dataDir:stateDir,readEntries:async(...args)=>{
   assert.equal(args.length,0)
   return [
     {kind:'角色',name:'潮汐',aliases:'小海浪',meaning:'浅蓝短发',review_status:'approved'},
     {kind:'角色',name:'小海浪',meaning:'未准许的资料',review_status:'rejected'},
     {kind:'梗',name:'海浪',meaning:'这是梗',review_status:'approved'}]
 }})
 const book=createLifeSkillLearning({stateDir,getSceneRoles:lookup.sceneRoles})
 const scenes=[{source:'旧画面',note:'小海浪站在海边'}]
 const first=await book.recallScenes(scope,scenes,live)
 assert.equal(first.rows[0].candidates[0].label,'潮汐')
 assert.match(first.rows[0].candidates[0].hint,/仅命中文字档案/)
 assert.doesNotMatch(JSON.stringify(first.rows),/未准许|这是梗/)
 const done=lookup.beginMutation()
 assert.equal(first.isCurrent(),false)
 assert.deepEqual((await book.recallScenes(scope,scenes,live)).rows,[])
 done()
 assert.equal(first.isCurrent(),false)
 assert.ok(manage(book,{op:'studyPermission',key:'visualRecognition',enabled:false}).ok)
 assert.equal(await book.recallScenes(scope,scenes,live),null)
})

test('临时排序逐批计分，多查询保持原顺序，迟到或损坏的批次不返回部分候选',async t=>{
 const stateDir=dir(t),docs=Array.from({length:50},(_,id)=>({id,text:String(id)}))
 let calls=0,mode='ok'
 const ctrl=new AbortController()
 const index=createEmbeddingMemoryIndex({dataDir:stateDir,dimension:2,provider:{
   embedQuery:async q=>q==='绿'?[0,1]:[1,0],
   embedDocuments:async texts=>{
     calls++
     if(calls===2&&mode==='blocked'){
       ctrl.abort()
       return new Promise(()=>{})
     }
     if(calls===2&&mode==='bad')return Array(texts.length).fill([NaN,1])
     return texts.map(t=>Number(t)%2?[0,1]:[1,0])
   }
 }})
 const rank=()=>index.rankTransient(['绿','蓝'],docs,live,{signal:ctrl.signal})
 const ids=docs.map(d=>d.id)
 assert.deepEqual(await rank(),[ids.filter(id=>id%2),ids.filter(id=>!(id%2))])
 assert.equal(calls,3)
 for(mode of ['bad','blocked']){
   calls=0;assert.deepEqual(await rank(),[]);assert.equal(calls,2)
 }
 assert.deepEqual(await rank(),[]);assert.equal(calls,2)
})

test('画面中的名称与外形指向不同档案时并列保留，重命名后不再沿用旧名',async t=>{
 const stateDir=dir(t),book=createLifeSkillLearning({stateDir})
 const create=(title,label,features)=>manage(book,{op:'suggest',title,goal:'比较形象',reference:{label,features}})
 const {id}=create('远山练习','远山','蓝色发带')
 create('山雀练习','山雀','红色帽子')
 const scenes=[{source:'当前画面',note:'远山站在窗前，红色帽子'}]
 const before=await book.recallScenes(scope,scenes,live)
 const cards=before.rows[0].candidates
 assert.deepEqual(cards.map(r=>r.label),['远山','山雀'])
 assert.ok(cards.every(r=>r.warning?.includes('需要核对')))
 assert.ok(manage(book,{op:'guide',id,reference:{label:'青岚',features:'蓝色发带'},term:'',guidance:''}).ok)
 assert.equal(before.isCurrent(),false)
 const after=await book.recallScenes(scope,scenes,live)
 assert.deepEqual(after.rows[0].candidates.map(r=>r.label),['山雀'])
 assert.match(after.rows[0].candidates[0].hint,/身份未定/)
})
