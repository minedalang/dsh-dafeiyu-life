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
 assert.ok(open().manage(scope,{op:'studyPermission',key:'autonomy',enabled:true,revision:0},live).ok)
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
 assert.ok(book.manage(scope,{op:'studyPermission',key:'autonomy',enabled:true,revision:0},live).ok)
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
 assert.ok(book.manage(scope,{op:'studyPermission',key:'autonomy',enabled:true,revision:0},live).ok)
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
 assert.ok(book.manage(scope,{op:'studyPermission',key:'autonomy',enabled:true,revision:0},live).ok)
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
 assert.ok(book.manage(scope,{op:'studyPermission',key:'autonomy',enabled:true,revision:0},live).ok)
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

function practiceFixture(t){
 let now=Date.parse('2026-12-18T08:00:00Z')
 const root=dir(t),open=()=>createLifeSkillLearning({stateDir:root,now:()=>now})
 const book=open()
 for(const key of ['enabled','inbox','sketch'])assert.ok(manage(book,{op:'studyPermission',key,enabled:true}).ok)
 const add=(title,extra={})=>{
   const result=book.fromSession(scope,{title,goal:'练习'+title,learningTrack:'skill',...extra},'试试'+title,live)
   assert.ok(result.ok,JSON.stringify(result));return result.id
 }
 const offer=(context={})=>book.offerStudyStart(scope,{context}).window
 const cards=w=>JSON.parse(w.prompt.split('\n')[1])
 return {root,book,open,add,offer,cards,rows:()=>open().inspect(scope).study.projects,day:()=>{now+=86400000}}
}
test('联想分别保留经历与念头命中，旧题在本轮内可见且不会串写',async t=>{
 const x=practiceFixture(t)
 const id=x.add('折扇速写')
 x.add('山泉回声');x.add('山泉节奏');x.add('天空配色')
 const w=x.offer({experience:'听到山泉节奏和山泉回声',thought:'折扇速写'})
 const cards=x.cards(w)
 assert.equal(cards.length,2)
 assert.equal(cards[1].title,'折扇速写')
 const firstAttempt={note:'沿扇骨画出外弧',next:'尝试半开',method:'先定半径',review:'折面间距过宽',sketch:[[[1,1],[4,4]]]}
 const draft={ref:cards[1].ref,decision:{choice:'accept',why:'想试弧线'},firstAttempt}
 assert.equal((await w.apply(draft,live)).workSaved,true)
 assert.equal((await w.apply(draft,live)).ok,false)
 assert.equal(x.rows().find(r=>r.id===id).artifact.version,1)
 assert.ok(x.rows().filter(r=>r.id!==id).every(r=>!r.step))
 x.day()
 const next=x.offer({retained:['还惦记折扇速写']})
 assert.match(next.prompt,/先定半径/);assert.match(next.prompt,/折面间距过宽/)
 const result=await next.apply({ref:x.cards(next)[0].ref,revise:true,note:'收小折面间距',review:'半开轮廓更窄',next:'改画侧面',sketch:[[[1,1],[2,4]]]},live)
 assert.equal(result.studyProgress.crossDay,true)
 assert.equal(result.studyProgress.step,'revision')
 assert.equal(x.rows().find(r=>r.id===id).artifact.version,2)
})
test('联想只在派发后轮换，搁置不催促，已拒绝建议不能回流',async t=>{
 const x=practiceFixture(t)
 for(const title of ['水波造型','云朵明暗','风车结构','松针线条'])x.add(title)
 assert.equal(x.offer(),undefined)
 assert.equal(x.offer({experience:'昨晚下了一场雪'}),undefined)
 const same=()=>x.offer({experience:'水波造型 云朵明暗 风车结构 松针线条'})
 const w=same(),names=o=>o?x.cards(o).map(r=>r.title):[]
 assert.deepEqual(names(same()),names(w))
 w.delivered()
 assert.ok(names(same()).every(s=>!names(w).includes(s)))
 assert.ok((await w.apply({ref:x.cards(w)[0].ref,decision:{choice:'defer',why:'还想先看看别的事'}},live)).ok)
 const title=names(w)[0]
 assert.ok(!names(x.offer({thought:'练习别的事情'})).includes(title))
 assert.equal(x.offer({retained:['练习山水']}),undefined)
 const revisit=x.offer({thought:title})
 assert.equal(names(revisit)[0],title)
 assert.ok((await revisit.apply({ref:x.cards(revisit)[0].ref,decision:{choice:'decline',why:'现在没有兴趣'}},live)).ok)
 assert.ok(!names(x.offer({thought:title})).includes(title))
 assert.equal(x.rows().find(r=>r.title===title).status,'shelved')
})
test('没有示意时不提供正文，跨轮或越权操作无效，不能将工具夹进首次尝试',async t=>{
 const x=practiceFixture(t)
 x.add('山风短句')
 assert.equal(x.book.offerStudyStart(scope).window,undefined)
 const w=x.offer({thought:'山风短句'}),ref=x.cards(w)[0].ref,decision={choice:'accept',why:'试试长短句'}
 const firstAttempt={note:'雾散，山风穿过石阶',next:'练习留白'}
 for(const draft of [{ref,decision,firstAttempt},{decision,firstAttempt:{...firstAttempt,use:{tool:'unused'}}},
   {decision,firstAttempt:{...firstAttempt,sketch:[[]]}},{decision,search:{index:1}},{decision,id:1}]){
  const o=x.offer({thought:'山风短句'})
  assert.equal((await o.apply({ref:x.cards(o)[0].ref,...draft},live)).ok,false)
 }
 assert.equal(x.rows()[0].decision.choice,'pending')
 assert.equal(x.rows()[0].step,undefined)
 assert.ok(manage(x.book,{op:'studyPermission',key:'inbox',enabled:false}).ok)
 assert.equal(w.current(),false)
 assert.equal((await w.apply({ref,decision,firstAttempt},live)).ok,false)
 assert.equal(x.offer({thought:'山风短句'}),undefined)
})
test('文字技能不能从撤权的图片建议或歧义匹配中取得主会话练习引用',t=>{
 const x=practiceFixture(t)
 x.add('远山明暗');x.add('远山轮廓')
 x.add('临摹石桥',{save_image:true})
 for(const query of ['远山','临摹石桥'])assert.ok(!x.book.skillRecall(scope,query,live,{owner:true}).some(c=>c.practice))
})

test('跨题迁移必须引用同轮另一题已提供的方法，同文新版本也不能沿用旧引用',async t=>{
 const x=practiceFixture(t)
 const source=x.add('拱桥间距')
 const w=x.offer({thought:'拱桥间距'})
 const practice=await w.apply({ref:x.cards(w)[0].ref,decision:{choice:'accept',why:'想试等分'},
   firstAttempt:{note:'用中线等分桥面',next:'换材料',method:'先定中线再分两边'}},live)
 assert.ok(practice.ok)
 const destination=x.add('竹帘间距')
 for(const name of ['屋角明暗','倒影疏密','台阶层次'])x.add(name)
 const make=()=>x.offer({experience:'竹帘间距',thought:'拱桥间距'})
 const submit=(o,transferRef=x.cards(o)[1].ref)=>o.apply({ref:x.cards(o)[0].ref,decision:{choice:'accept',why:'想比较密度'},
   firstAttempt:{note:'把竹帘分成两部分后交替留空',next:'调疏密',review:'中间的留白不够均匀',transferRef}},live)
 const old=make()
 assert.equal(x.cards(old)[1].canTransfer,true)
 const newer=make()
 assert.ok((await newer.apply({ref:x.cards(newer)[1].ref,note:'重新画出中线',next:'再试',method:'先定中线再分两边'},live)).ok)
 assert.equal((await submit(old)).ok,false)
 assert.equal((await submit(make(),x.cards(old)[1].ref)).ok,false)
 const result=await submit(make())
 assert.equal(result.studyProgress.transferred,true)
 const rows=x.rows(),transfer=rows.find(r=>r.id===destination).step.transfer
 assert.equal(transfer.id,source)
 assert.equal(transfer.number,rows.find(r=>r.id===source).number)
})

test('文字作品修改必须提供上版及复盘，错误版本不改变原稿',async t=>{
 const x=practiceFixture(t)
 x.add('纸船短句')
 const first=x.offer({thought:'纸船短句'})
 const receipt=await first.apply({ref:x.cards(first)[0].ref,decision:{choice:'accept',why:'试试动词'},
   firstAttempt:{note:'用短句写出动作',next:'改一个词',work:{name:'河面',body:'纸船过桥'}}},live)
 assert.ok(receipt.workSaved)
 for(const base of [2,1]){
  const w=x.offer({thought:'纸船短句'})
  const result=await w.apply({ref:x.cards(w)[0].ref,note:'改成慢动作',review:'用漂更慢',next:'再试',work:{base,name:'河面',body:'纸船漂过桥'}} ,live)
  assert.equal(result.ok,base===1)
  assert.equal(x.rows()[0].artifact.version,base===1?2:1)
 }
})

test('撤权再恢复也不能使用原联想，新增其他课题不会撤销它',async t=>{
 const x=practiceFixture(t)
 x.add('薄云明暗')
 const w=x.offer({thought:'薄云明暗'})
 x.add('雨夜声响')
 assert.equal(w.current(),true)
 for(const enabled of [false,true])assert.ok(manage(x.open(),{op:'studyPermission',key:'inbox',enabled}).ok)
 assert.equal(w.current(),false)
 const result=await w.apply({ref:x.cards(w)[0].ref,decision:{choice:'accept',why:'想画淡色'}},live)
 assert.equal(result.reason,'revoked')
 assert.equal(x.rows().find(r=>r.title==='薄云明暗').decision.choice,'pending')
})

test('长稿不会只凭版本号覆盖，仍可记录独立练习和在专心学习查看原稿',async t=>{
 const x=practiceFixture(t),title='潮间带短文',id=x.add(title)
 const w=x.offer({thought:title}),body='在黄昏等潮水退去。'.repeat(120)
 const result=await w.apply({ref:x.cards(w)[0].ref,decision:{choice:'accept',why:'试一试'},
   firstAttempt:{note:'写一段涨落',next:'试试缩句',work:{name:'海边',body}}},live)
 assert.equal(result.workSaved,true)
 const next=x.offer({thought:title}),[card]=x.cards(next)
 assert.ok(next.prompt.length<=1000)
 assert.equal(card.original,undefined)
 assert.doesNotMatch(next.prompt,/在黄昏/)
 const rejected=await next.apply({ref:card.ref,note:'缩句',next:'换一种说法',review:'更短了',work:{name:'海边',base:1,body:'黄昏退潮'}},live)
 assert.equal(rejected.ok,false)
 assert.ok(x.book.offer(scope,{studyOnly:true}).prompt.includes(body))
 const clean=x.offer({thought:title})
 assert.ok((await clean.apply({ref:x.cards(clean)[0].ref,note:'试着用潮声表现变化',next:'新角度'},live)).ok)
 assert.equal(x.rows().find(r=>r.id===id).artifact.version,1)
})

test('私下模型总长按完整模块让出空间，超出目标保留必要材料',async()=>{
 const {privateTurn}=await import('../lib/life-prompt-budget.mjs')
 const offer={window:{prompt:'技'.repeat(850)},overview:{open:1},domains:['练习']}
 const material=JSON.stringify({text:'画'.repeat(5900)})
 const turn=privateTurn({before:[material],after:['返回合法 JSON'],offer,material,selection:{prompt:'线'.repeat(220)}})
 assert.equal(turn.window,null)
 assert.equal(turn.clues,null)
 assert.equal(turn.budget.skills,0)
 assert.ok(turn.prompt.includes(material))
 assert.ok(turn.prompt.endsWith('返回合法 JSON'))
 const over=privateTurn({before:[material,material],after:[],offer,material:material+material})
 assert.equal(over.budget.over,over.prompt.length-6000)
 assert.equal(over.budget.material,2*material.length)
})

test('关闭画布授权后联想不提供旧画线条',async t=>{
 const x=practiceFixture(t),title='枯叶轮廓'
 x.add(title)
 const w=x.offer({thought:title})
 assert.ok((await w.apply({ref:x.cards(w)[0].ref,decision:{choice:'accept',why:'想画树叶'},
   firstAttempt:{note:'先画叶脉',next:'画叶缘',sketch:[[[2,3],[20,24]]]}},live)).workSaved)
 assert.ok(x.cards(x.offer({thought:title}))[0].original.lines)
 assert.ok(manage(x.book,{op:'studyPermission',key:'sketch',enabled:false}).ok)
 const next=x.offer({thought:title})
 assert.equal(x.cards(next)[0].canSketch,false)
 assert.equal(x.cards(next)[0].original,undefined)
})

test('同一文字练习在主人主动回忆和私下回忆给出相同版本与复盘，练习权独立',async t=>{
 const x=practiceFixture(t),title='纸船短句',id=x.add(title)
 const firstAttempt={note:'私下试作',method:'留白',review:'节奏太快',next:'试试换行',work:{name:'雨天',body:'私人原稿'}}
 assert.ok((await study(x.book,id,{decision:{choice:'accept',why:'想试试'},firstAttempt})).ok)
 const read=opts=>x.open().skillRecall(scope,title,live,opts)
 const owner=read({owner:true}),inner=read()
 assert.equal(owner[0].summary,inner[0].summary)
 assert.match(owner[0].summary,/实际尝试 1 次.*雨天.*第 1 版.*留白.*节奏太快.*试试换行/)
 assert.ok(owner[0].practice);assert.equal(inner[0].practice,undefined)
 assert.doesNotMatch(JSON.stringify([inner,owner]),/私人原稿|私下试作/)
 assert.deepEqual(read({publicOnly:true,channel:'comment'}),[])
 assert.ok(manage(x.book,{op:'pause',id}).ok)
 assert.equal(owner.validateRecall(),false);assert.equal(inner.validateRecall(),false)
})

test('私域四条参考兼顾不同来源，保留原核验且没有执行引用',()=>{
 let allowed=true
 const group=(...names)=>Object.assign(names.map(summary=>({summary,practice:{id:1}})),{validateRecall:()=>allowed})
 const c=privateCognitionContext({roles:group('角色甲','角色乙','角色丙','角色丁'),skills:group('旧方法'),culture:group('语境'),current:live})
 assert.deepEqual(c.rows.map(x=>x.summary),['角色甲','旧方法','语境','角色乙'])
 assert.doesNotMatch(JSON.stringify(c.rows),/practice/)
 allowed=false
 assert.equal(c.isCurrent(),false)
})

for(const mode of ['addition','wrong-base','new-target','changed','grant','source','creation','expired-turn','damaged'])
test('专心学习保留原题及来源权限，新增不影响改稿 '+mode,async t=>{
 const x=practiceFixture(t),id=x.add('纸船短句')
 const start={note:'一场雨',next:'再听',work:{name:'雨声',body:'雨滴落下'}}
 assert.ok((await study(x.book,id,{decision:{choice:'accept',why:'好奇'},firstAttempt:start})).ok)
 const other=x.add('旋律起伏')
 assert.ok((await study(x.book,other,{decision:{choice:'accept',why:'换种方式'},firstAttempt:{note:'另一次尝试',method:'放慢节奏',review:'效果还好',next:'换个意象'}})).ok)
 let receipt
 const studyTurn={prepareThought:r=>{receipt=r;return 'b'.repeat(64)}}
 const open=()=>x.open().offer(scope,{platform:true,studyOnly:true,existingOnly:true,reviewNew:true,studyTurn})
 const focus=open(),ordinary=x.open().offer(scope)
 assert.ok(focus.current()&&focus.prompt.includes('雨滴落下'))
 const fresh=x.add('逐列累加')
 assert.ok(focus.current()&&!ordinary.current())
 const draft={kind:'study',id,note:'停顿',next:'再听一遍',review:'换行后留白',work:{base:1,name:'雨声',body:'雨滴，落下'}}
 if(mode==='wrong-base')draft.work.base=2
 if(mode==='new-target')draft.id=fresh
 if(mode==='changed')assert.ok(manage(x.book,{op:'pause',id}).ok)
 if(mode==='grant')for(const enabled of [false,true])assert.ok(manage(x.book,{op:'studyPermission',key:'inbox',enabled}).ok)
 if(mode==='source'){
  draft.transferFrom=other
  assert.ok((await study(x.book,other,{note:'换了节奏',method:'放慢节奏',review:'比较',next:'再试'})).ok)
 }
 if(mode==='damaged'){
  const {writeFileSync}=await import('node:fs')
  // A broken original must remain broken, even if the index is unchanged.
  const row=x.rows().find(r=>r.id===id)
  assert.ok(row.artifact)
  const root=join(x.root,'local-workbench',scope)
  const {readFileSync}=await import('node:fs')
  const head=JSON.parse(readFileSync(join(root,'index.json'))).study.projects.find(p=>p.id===id).head
  writeFileSync(join(root,'projects',String(id),head+'.json'),'{}')
 }
 const before=x.open().inspect(scope).revision
 const result=await focus.study(mode==='creation'?{kind:'study',interestOnly:true,title:'海浪',goal:'听听水声',newReason:'海浪与雨声不同'}:draft,()=>mode!=='expired-turn')
 assert.equal(result.ok,mode==='addition',JSON.stringify(result))
 if(result.ok){
   assert.equal(receipt.revision,before+1)
   assert.ok(result.studyCurrent(studyTurn))
   assert.equal(result.studyCurrent({}),false)
   assert.ok(x.open().reconcileStudyThought(scope,live,verify=>verify(receipt,'b'.repeat(64))))
   assert.equal((await focus.study(draft,live)).ok,false)
   assert.equal(x.rows().find(r=>r.id===id).artifact.version,2)
   const next=open()
   x.add('独立的第三件事')
   assert.ok(next.current())
   assert.equal(result.studyCurrent(studyTurn),false)
   assert.equal(x.open().reconcileStudyThought(scope,live,verify=>verify(receipt,'b'.repeat(64))),false)
 }else{
   assert.equal(x.open().inspect(scope).revision,before)
   assert.equal(receipt,undefined)
   if(mode!=='damaged')assert.equal(x.rows().find(r=>r.id===id).artifact.version,1)
 }
 assert.equal(x.rows().find(r=>r.id===fresh).decision.choice,'pending')
})

test('两个并行旧稿提案仅一个能写入，共存的新课题保留',async t=>{
 const x=practiceFixture(t)
 const {id}=x.book.offerStudyStart(scope).save({title:'两棵树',goal:'描写树影',note:'风起',next:'写风停'},live)
 const focus=()=>x.open().offer(scope,{studyOnly:true,reviewNew:true,existingOnly:true})
 const a=focus(),b=focus()
 const extra=x.add('溪流')
 const submit=(o,body)=>o.study({kind:'study',id,note:body,next:'换个角度',work:{name:'树影',body}},live)
 const results=await Promise.all([submit(a,'枝头静了'),submit(b,'树荫静了')])
 assert.equal(results.filter(r=>r.ok).length,1)
 assert.equal(x.rows().find(r=>r.id===id).artifact.version,1)
 assert.equal(x.rows().find(r=>r.id===extra).decision.choice,'pending')
})

test('无练习的推测跨独处、主人和私下回想共用一个版本，纠正、撤回和撤权都失效',async t=>{
 const stateDir=dir(t),open=()=>createLifeSkillLearning({stateDir})
 assert.ok(open().manage(scope,{op:'studyPermission',key:'autonomy',enabled:true,revision:0},live).ok)
 const {id}=open().offerStudyStart(scope).interest({title:'窗边色彩',goal:'理解光影',learningTrack:'research'},live)
 const save=(base,text)=>study(open(),id,{rethink:{base,why:'重新比较',...(text?{text,basis:'reflection'}:{basis:'withdraw'})}})
 const recall=(options={},q='窗边色彩')=>open().skillRecall(scope,q,live,options)
 const context=()=>{
   const skills=recall(),roles=open().characterRecall(scope,'窗边色彩',live)
   return privateCognitionContext({skills,roles,culture:[],current:live})
 }
 assert.ok((await save(1,'午后偏黄')).ok)
 const owner=recall({owner:true},'午后偏黄'),before=context()
 assert.match(owner[0].summary,/个人理解（待核）.*午后偏黄/)
 assert.ok(before.isCurrent())
 for(const channel of ['comment','dm'])assert.deepEqual(recall({publicOnly:true,channel}),[])
 assert.equal(open().skillRecall('d'.repeat(16),'窗边色彩',live).length,0)
 assert.ok((await save(2,'阴天偏蓝')).ok)
 assert.equal(before.isCurrent(),false)
 assert.equal(owner.validateRecall(),false)
 assert.equal(recall({},'午后偏黄').length,0)
 assert.match(context().rows[0].summary,/阴天偏蓝/)
 const menu=open().offerStudyStart(scope,{context:{explore:true}}).window
 assert.match(menu.prompt,/阴天偏蓝/)
 assert.doesNotMatch(menu.prompt,/午后偏黄/)
 assert.ok((await save(3)).ok)
 assert.equal(menu.current(),false)
 assert.equal(context(),null)
 assert.equal(recall({owner:true}).length,0)
 const book=open(),snapshot=book.inspect(scope)
 assert.equal(snapshot.study.projects[0].progress,undefined)
 const history=book.studyHistory(scope,{id,revision:snapshot.revision},live)
 assert.deepEqual(history.map(r=>r.insight?.text),[undefined,'阴天偏蓝','午后偏黄',undefined])
 assert.ok(history.every(r=>!r.activity.attempt))
 assert.ok((await save(4,'重新推测')).ok)
 const last=recall()
 assert.ok(manage(open(),{op:'pause',id}).ok)
 assert.equal(last.validateRecall(),false)
 assert.equal(recall().length,0)
})

test('只有展开且可自主编辑的课题能换目标，旧版本、重复、情绪与权限混写无副作用',async t=>{
 const book=createLifeSkillLearning({stateDir:dir(t)})
 assert.ok(book.manage(scope,{op:'studyPermission',key:'autonomy',enabled:true,revision:0},live).ok)
 const {id}=book.offerStudyStart(scope).save({title:'小调',goal:'学习节奏',learningTrack:'skill',note:'拍手',next:'比较',
   method:'拍一次',check:{required:['拍手']}},live)
 const before=book.offer(scope)
 const reframe={base:1,title:'重音',goal:'比较节奏',learningTrack:'research',why:'想先弄懂差异'}
 const rethink={base:1,basis:'attempt',text:'节拍可能相同',why:'拍手得出'}
 for(const field of ['emotion','mood_update','permission','identity','account','external-receipt','anchor','sourceEntry']){
   for(const draft of [{reframe:{...reframe,[field]:1}},{rethink:{...rethink,[field]:1}},{reframe,[field]:1}])
     assert.equal((await study(book,id,draft)).ok,false)
 }
 assert.equal(book.inspect(scope).revision,2)
 assert.ok((await study(book,id,{rethink})).ok)
 assert.equal((await before.study({kind:'study',id,reframe},live)).reason,'revoked')
 assert.equal((await study(book,id,{reframe})).ok,false)
 assert.ok((await study(book,id,{reframe:{...reframe,base:2}})).ok)
 const row=book.inspect(scope).study.projects[0]
 assert.equal(row.title,'重音')
 assert.equal(row.learningTrack,'research')
 assert.equal(row.progress.attempts,1)
 assert.equal(row.insight,undefined)
 assert.equal(row.step.textCheck.passed,true)
 assert.match(row.learningStage.label,/新目标待验证/)
 assert.doesNotMatch(book.offer(scope).prompt,/节拍可能相同/)
 const other=manage(book,{op:'suggest',title:'河岸',goal:'声音'})
 assert.equal((await study(book,other.id,{reframe})).ok,false)
 assert.equal((await study(book,id,{reframe:{...reframe,base:3,title:'河 岸',goal:'声音'}})).reason,'unchanged')
 assert.ok(manage(book,{op:'suggest',title:'云',goal:'光影'}).ok)
 assert.ok(manage(book,{op:'suggest',title:'风',goal:'气流'}).ok)
 assert.equal((await study(book,id,{rethink:{...rethink,base:3}})).ok,false)
})

test('作品或练习更新后，对应版本的见解不再作为当前认知',async t=>{
 const book=createLifeSkillLearning({stateDir:dir(t)})
 assert.ok(book.manage(scope,{op:'studyPermission',key:'autonomy',enabled:true,revision:0},live).ok)
 const {id}=book.offerStudyStart(scope).interest({title:'泉水',goal:'辨音'},live)
 const rethink=(base,basis)=>study(book,id,{rethink:{base,basis,text:'很轻柔',why:'根据原稿'}})
 for(const basis of ['work','attempt','fact','emotion'])assert.equal((await rethink(1,basis)).ok,false)
 const save=body=>study(book,id,body)
 assert.ok((await save({note:'听声',next:'再试',work:{name:'片段',body:'潺潺'}})).ok)
 assert.ok((await rethink(2,'work')).ok)
 assert.equal(book.inspect(scope).study.projects[0].insight.sourceEntry,2)
 assert.ok((await save({note:'换水源',next:'比较',review:'更响',work:{name:'片段',body:'轰鸣',base:1}})).ok)
 assert.doesNotMatch(book.offer(scope).prompt,/很轻柔/)
 assert.ok((await rethink(4,'attempt')).ok)
 assert.ok((await save({note:'新练习',next:'明天听'})).ok)
 assert.doesNotMatch(book.skillRecall(scope,'泉水',live)[0].summary,/很轻柔/)
})
