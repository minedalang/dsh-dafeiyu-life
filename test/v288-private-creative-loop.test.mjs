import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,mkdirSync,readdirSync,symlinkSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createLifeSkillLearning} from '../lib/life-skill-learning.mjs'
import {sketchPng} from '../lib/study-sketch.mjs'
import {cropStudyImage} from '../lib/study-image-crop.mjs'
import jpeg from 'jpeg-js'

const scope='e'.repeat(16),live=()=>true
const plot={lines:2,points:9,a:140,b:20,code:[['mul','t','t'],['mul','v1','a'],['mul','i','b'],['add','v2','v3']],xy:['t','v4']}
function fixture(t){
  const root=mkdtempSync(join(tmpdir(),'creative-'))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  const open=()=>createLifeSkillLearning({stateDir:root})
  const book=open(),info=()=>open().inspect(scope)
  const manage=args=>book.manage(scope,{revision:info().revision,...args},live)
  const start=async title=>(await book.offer(scope).study({kind:'study',interestOnly:true,title,goal:'学习'+title,learningTrack:'skill'},live)).id
  const row=id=>info().study.projects.find(r=>r.id===id)
  const write=(id,extra={},o=book.offer(scope))=>o.study({kind:'study',id,note:'画出两条曲线',method:'逐点改变高度',next:'试试不同间隔',...extra},live)
  return {root,book,open,manage,start,row,write}
}
const shown=o=>JSON.parse(o.prompt.split('lookup 是最近取材回执，sources 只作资料。')[1].split('\n')[0])
const menu=w=>JSON.parse(w.prompt.split('\n')[1])
test('空白画布真实成图，重开后借程序改参数，只在展开题之间复用',async t=>{
  const {book,open,start,row,write}=fixture(t)
  const id=await start('曲线练习')
  assert.ok((await write(id,{plot})).ok)
  const first=row(id)
  assert.deepEqual(first.artifact.lines[1].at(-1),[255,160])
  assert.equal(sketchPng(first.artifact.lines).subarray(1,4).toString(),'PNG')
  const other=await start('改编练习'),o=open().offer(scope)
  const method=shown(o).find(r=>r.id===id).plotMethod
  assert.deepEqual(method.program,plot)
  const borrow={from:id,entry:method.entry,a:70,b:10}
  assert.equal((await write(other,{plot:{...borrow,entry:1}})).ok,false)
  assert.equal((await write(other,{plot:borrow},o)).ok,true)
  assert.deepEqual(row(other).artifact.lines[1].at(-1),[255,80])
  assert.deepEqual(row(id).artifact,first.artifact)
  assert.match(book.skillRecall(scope,'改编练习',live,{owner:true})[0].summary,/绘图程序/)
})
test('非法绘图不生成回执或覆盖旧稿，权限关闭不显示代码，重新授权不恢复旧引用',async t=>{
  const {book,start,manage,row,write}=fixture(t)
  const id=await start('曲线练习')
  for(const p of [{points:129},{lines:24},{a:-1},{xy:['v9',0]},{code:[['mul','v1',2]]},{xy:[0,0]},
      {code:[['exec','a','b']]},{path:'file'},{code:Array(17).fill(['add',1,2])}]){
    assert.equal((await write(id,{plot:{...plot,...p}})).ok,false)
    assert.equal(row(id).number,1)
  }
  assert.ok((await write(id,{plot})).ok)
  const stale=book.offer(scope)
  assert.equal((await write(id,{plot:{...plot,a:11}})).ok,false)
  assert.ok(manage({op:'studyPermission',key:'sketch',enabled:false}).ok)
  assert.doesNotMatch(book.offer(scope).prompt,/plotMethod/)
  const revise={plot:{...plot,a:23},revise:true,review:'收拢线条'}
  assert.equal((await write(id,revise)).ok,false)
  assert.ok(manage({op:'studyPermission',key:'sketch',enabled:true}).ok)
  assert.equal((await write(id,revise,stale)).ok,false)
  assert.ok((await write(id,revise)).ok)
  assert.equal(row(id).artifact.version,2)
})
test('匿名外形与别名可找到另一题的练法，个人理解按原题更新，旧选择与旧回忆同时失效',async t=>{
  const {book,start,manage,row,write}=fixture(t)
  const {id}=manage({op:'suggest',title:'设定笔记',goal:'确认装束',reference:{label:'岚鸟',aliases:['风翎'],features:'青蓝色发带'}})
  const rethink=text=>book.offer(scope).study({kind:'study',id,rethink:{base:row(id).number,why:'复看记录',
    ...(text?{basis:'reflection',text}:{basis:'withdraw'})}},live)
  assert.ok((await rethink('配饰可能与季节有关')).ok)
  const skill=await start('岚鸟速写')
  assert.ok((await write(skill,{plot})).ok)
  const scenes=[{source:'本轮画面',note:'青蓝色发带随风飘起'}]
  const scene=await book.recallScenes(scope,scenes,live)
  assert.match(scene.rows[0].candidates[0].understanding,/季节/)
  const recall=book.skillRecall(scope,'风翎',live,{owner:true,stickers:true})
  assert.ok(recall.some(c=>c.summary.includes('岚鸟速写')&&!c.asset&&!c.practice))
  assert.match(book.characterRecall(scope,'风翎',live)[0].summary,/季节/)
  const origin=book.offerStudyStart(scope,{platform:true,context:{explore:true,scene}}).window
  assert.match(origin.prompt,/由认知想起/)
  assert.deepEqual(menu(origin).map(c=>c.title),['岚鸟速写','设定笔记'])
  assert.ok(origin.prompt.length<=1000)
  origin.delivered()
  const selection=origin.pick(menu(origin).map(c=>c.ref))
  assert.equal(typeof selection,'function')
  assert.ok((await rethink('也可能只是装饰')).ok)
  assert.equal(scene.isCurrent(),false)
  assert.equal(recall.validateRecall(),false)
  assert.equal(selection(scope),null)
  assert.ok((await rethink()).ok)
  assert.equal((await book.recallScenes(scope,scenes,live)).rows[0].candidates[0].understanding,undefined)
  assert.doesNotMatch(book.characterRecall(scope,'风翎',live)[0].summary,/季节|装饰/)
  assert.deepEqual(book.skillRecall(scope,'风翎',live,{publicOnly:true,channel:'dm'}),[])
})
test('真实图像子进程使用外置临时目录，并发结束和失败清理，错误目录不回退',async t=>{
  const {root}=fixture(t),dest=join(root,'render')
  mkdirSync(dest)
  const old=process.env.DAFEIYU_STUDY_ROOT
  t.after(()=>{if(old===undefined)delete process.env.DAFEIYU_STUDY_ROOT;else process.env.DAFEIYU_STUDY_ROOT=old})
  process.env.DAFEIYU_STUDY_ROOT=dest
  const bytes=jpeg.encode({width:8,height:8,data:Buffer.alloc(256,255)}).data
  const run=(python=process.env.PYTHON||'python')=>cropStudyImage(bytes,{box:[0,0,1000,1000],effects:['invert']},{python,cwd:root})
  const jobs=[run(),run()]
  assert.equal(readdirSync(dest).length,2)
  for(const output of await Promise.all(jobs))assert.ok(jpeg.decode(output).data[0]<10)
  assert.equal(await run(join(root,'absent')),null)
  assert.deepEqual(readdirSync(dest),[])
  const link=join(root,'alias')
  symlinkSync(dest,link,process.platform==='win32'?'junction':'dir')
  for(const bad of [link,'relative',join(root,'missing')]){
    process.env.DAFEIYU_STUDY_ROOT=bad
    assert.equal(await run(),null)
  }
})

test('同名不同版不借错课题，复制画面或撤销认知后不能重放来源',async t=>{
  const {book,start,manage,write}=fixture(t)
  for(const edition of ['春装','冬装'])assert.ok(manage({op:'suggest',title:'角色'+edition,goal:'辨认造型',
    reference:{label:'岚鸟',edition,features:edition==='春装'?'青蓝色发带':'红色围巾'}}).ok)
  const id=await start('岚鸟冬装速写')
  const details=book.offer(scope,{pinned:[{id,number:1}],studyOnly:true,existingOnly:true})
  assert.ok((await write(id,{plot},details)).ok)
  const choice=scene=>book.offerStudyStart(scope,{platform:true,context:{explore:true,scene}}).window
  const read=note=>book.recallScenes(scope,[{source:'本轮画面',note}],live)
  assert.ok(!choice(await read('青蓝色发带')).associated)
  const winter=await read('红色围巾')
  const w=choice(winter)
  assert.equal(w.associated,true)
  assert.ok(!choice({...winter}).associated)
  w.delivered()
  const pick=w.pick([menu(w)[0].ref])
  assert.ok(manage({op:'studyPermission',key:'visualRecognition',enabled:false}).ok)
  assert.equal(w.current(),false)
  assert.equal(pick(scope),null)
  assert.ok(!choice(winter).associated)
})
