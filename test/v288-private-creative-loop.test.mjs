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
function fixture(t,{enabled=true}={}){
  const root=mkdtempSync(join(tmpdir(),'creative-'))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  const open=()=>createLifeSkillLearning({stateDir:root})
  if(enabled)assert.ok(open().manage(scope,{op:'studyPermission',key:'enabled',enabled:true,revision:0},live).ok)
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

import {auditArtSpace,createArtSpace,exportDrawing} from '../lib/study-art-space.mjs'
import {privateTurn} from '../lib/life-prompt-budget.mjs'
import {readFileSync,writeFileSync,renameSync,linkSync,unlinkSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
const cli=(...args)=>{
  const r=spawnSync(process.execPath,[fileURLToPath(new URL('../tools/study-space.mjs',import.meta.url)),...args],
    {encoding:'utf8',timeout:15000})
  assert.equal(r.stderr,'')
  const result=JSON.parse(r.stdout)
  assert.equal(r.status,result.ok?0:1)
  return result
}
function art(t,options){
  const f=fixture(t,options),parent=mkdtempSync(join(tmpdir(),'艺术 空间-'))
  const old=process.env.DAFEIYU_ART_SPACE
  t.after(()=>{
    if(old===undefined)delete process.env.DAFEIYU_ART_SPACE
    else process.env.DAFEIYU_ART_SPACE=old
    rmSync(parent,{recursive:true,force:true})
  })
  return {...f,parent}
}
test('逐版保存作品，断盘不丢原稿，重开后补存、去重、跨目录迁移与损坏拒绝',async t=>{
  const {root,parent,start,write,row,open,manage}=art(t)
  const id=await start('仅用于本机的标题')
  const init=cli('init',root,parent)
  assert.equal(init.ok,true)
  const path=process.env.DAFEIYU_ART_SPACE=init.path
  const first=await write(id,{plot})
  assert.equal(first.artStatus,'art-saved')
  assert.doesNotMatch(JSON.stringify(first),/art-|空间/)
  const folder=join(path,readdirSync(path).find(x=>x.startsWith('p')))
  const bytes=readFileSync(join(folder,'work.png'))
  assert.deepEqual(bytes,sketchPng(row(id).artifact.lines))
  assert.deepEqual(JSON.parse(readFileSync(join(folder,'drawing.json'))),{version:1,lines:row(id).artifact.lines,program:plot})
  renameSync(path,path+'.offline')
  const second=await write(id,{plot:{...plot,a:99},revise:true,review:'修改间距'})
  assert.equal(second.ok,true)
  assert.equal(second.artStatus,'art-unavailable')
  assert.equal(open().inspect(scope).study.projects[0].artifact.version,2)
  assert.deepEqual(readdirSync(parent),[path.split(/[/\\]/).at(-1)+'.offline'])
  mkdirSync(path)
  assert.equal(cli('sync',root,path).ok,false)
  assert.deepEqual(readdirSync(path),[])
  rmSync(path,{recursive:true})
  renameSync(path+'.offline',path)
  assert.equal(cli('sync',root,path).saved,1)
  assert.equal(cli('sync',root,path).existing,1)
  assert.equal(cli('init',root,path).ok,false)
  const recovered=cli('init',root,parent).path
  assert.equal(cli('recover',root,recovered).saved,2)
  assert.equal(cli('recover',root,recovered).existing,2)
  const copy=cli('copy',root,path,parent)
  assert.equal(copy.count,2)
  assert.notEqual(copy.path,path)
  assert.equal(cli('check',root,copy.path).bytes,copy.bytes)
  assert.deepEqual(readFileSync(join(folder,'work.png')),bytes)
  writeFileSync(join(folder,'work.png'),'broken')
  assert.equal(cli('check',root,path).ok,false)
  assert.equal(cli('copy',root,path,parent).ok,false)
  assert.equal(cli('check',root,copy.path).ok,true)
  assert.equal(manage({op:'studyPermission',key:'sketch',enabled:false}).ok,true)
  assert.equal(cli('sync',root,copy.path).reason,'disabled')
})
test('作品区拒绝跨域、旧授权、链接和核心目录，未发布的临时数据会清理',async t=>{
  const {root,parent,start,write,row}=art(t)
  const id=await start('练习甲')
  assert.ok((await write(id,{plot})).ok)
  const path=createArtSpace(root,scope,parent)
  const args={stateDir:root,scope,path,state:{enabled:true,sketch:true},row:row(id),current:live}
  assert.throws(()=>createArtSpace(root,scope,root))
  assert.throws(()=>auditArtSpace(root,'b'.repeat(16),path))
  const link=join(parent,'alias')
  symlinkSync(path,link,process.platform==='win32'?'junction':'dir')
  assert.equal(exportDrawing({...args,path:link}),'art-unavailable')
  let calls=0
  assert.equal(exportDrawing({...args,current:()=>++calls===1}),'art-unavailable')
  assert.equal(calls,2)
  for(const key of ['fromSession','sessionSupplement','ownerPicture','mergedInto'])
    assert.equal(exportDrawing({...args,row:{...args.row,[key]:true}}),undefined)
  const dup=join(parent,'duplicate')
  linkSync(join(path,'space-v1.json'),dup)
  assert.equal(exportDrawing(args),'art-unavailable')
  unlinkSync(dup)
  assert.deepEqual(readdirSync(path),['space-v1.json'])
})
test('用作品作依据主动停用绘图程序，保留作品和理解，旧选择和新借用都不可执行',async t=>{
  const {book,open,start,row,write}=fixture(t)
  const id=await start('曲线临摹')
  assert.ok((await write(id,{plot})).ok)
  const original=row(id),target=await start('另一份练习'),stale=book.offer(scope)
  const insight={base:original.number,basis:'work',text:'参数变化会挤在一起',why:'复看两条线的间隔',retirePlot:original.plotMethod.entry}
  const edit=x=>book.offer(scope).study({kind:'study',id,rethink:{...insight,...x}},live)
  for(const bad of [{retirePlot:1},{base:1},{basis:'reflection'},{retirePlot:0}])assert.equal((await edit(bad)).ok,false)
  const result=await edit({})
  assert.equal(result.plotStatus,'plot-retired')
  assert.equal(row(id).plotMethod,undefined)
  assert.equal(row(id).insight.text,insight.text)
  assert.deepEqual(row(id).artifact,original.artifact)
  const borrow={plot:{from:id,entry:insight.retirePlot,a:80,b:3}}
  for(const o of [stale,open().offer(scope)])assert.equal((await write(target,borrow,o)).ok,false)
})
test('超出私域软目标时用原有篇幅交付可选索引，不泄露方法、不授权尝试、不增加长度',async t=>{
  const {book,start,write,manage}=fixture(t)
  const id=await start('简笔线稿')
  assert.ok((await write(id,{plot})).ok)
  const offer=book.offerStudyStart(scope,{context:{explore:true}})
  const args={before:['声'.repeat(1900),'材'.repeat(886),'信'.repeat(4536)],after:['保留末尾'],interestOpen:true,offer}
  const baseline=privateTurn({...args,offer:{...offer,window:null}})
  const turn=privateTurn(args)
  assert.ok(turn.window?.compact)
  assert.ok(turn.prompt.length<=baseline.prompt.length)
  assert.ok(turn.prompt.includes(args.before.join('\n')))
  assert.doesNotMatch(turn.prompt,/逐点改变高度|study_now|plotMethod/)
  assert.equal(turn.window.apply,undefined)
  const [[ref,title]]=JSON.parse(turn.window.prompt.split('\n')[1])
  assert.equal(title,'简笔线稿')
  assert.equal(turn.window.pick([ref]),null)
  turn.window.delivered()
  assert.equal(turn.window.pick([menu(offer.window)[0].ref]),null)
  const chosen=turn.window.pick([ref])
  assert.equal(turn.window.pick([ref]),null)
  assert.ok(manage({op:'studyPermission',key:'sketch',enabled:false}).ok)
  assert.equal(chosen(scope),null)
})
test('目录自检走真实 Python 与渲染，目录不可用和解释器不可用分别报告',t=>{
  const {root}=fixture(t,{enabled:false})
  const python=process.env.PYTHON||'python'
  assert.ok(cli('probe',root,python).ok)
  assert.equal(cli('probe',join(root,'missing'),python).reason,'host-directory')
  assert.equal(cli('probe',root,join(root,'absent')).ok,false)
  assert.deepEqual(readdirSync(root),[])
})
test('自主改题后保留原画但不再自动附上旧目标的程序',async t=>{
  const {book,start,write,row}=fixture(t)
  const id=await start('描摹曲线')
  assert.ok((await write(id,{plot})).ok)
  const before=row(id)
  const result=await book.offer(scope).study({kind:'study',id,reframe:{base:before.number,
    title:'给曲线写说明',goal:'比较两种描述',learningTrack:'research',why:'换一个观察角度'}},live)
  assert.ok(result.ok)
  assert.deepEqual(row(id).artifact,before.artifact)
  assert.equal(row(id).plotMethod,undefined)
})
test('多工作台必须明确选择，另一私域不能向已绑定目录同步',async t=>{
  const {book,root,start,parent}=art(t)
  await start('练习甲')
  const other='a'.repeat(16)
  assert.ok(book.manage(other,{op:'studyPermission',key:'enabled',enabled:true,revision:0},live).ok)
  assert.ok(book.offerStudyStart(other).interest({title:'练习乙',goal:'试一试',learningTrack:'skill'},live).ok)
  assert.equal(cli('init',root,parent).reason,'select-one-local-workbench')
  assert.deepEqual(readdirSync(parent),[])
  const path=cli('init',root,parent,scope).path
  assert.equal(cli('sync',root,path,other).ok,false)
  assert.ok(cli('sync',root,path,scope).ok)
})

test('长上下文仅轮换实际展示的自选旧题，精简入口不扩大预算或写权限',async t=>{
  const {book,start}=fixture(t)
  await start('第一题')
  await start('第二题')
  const turn=()=>{
    const offer=book.offerStudyStart(scope,{context:{explore:true}})
    const args={before:['材'.repeat(6100)],after:['尾'],offer,interestOpen:false}
    const baseline=privateTurn({...args,offer:{...offer,window:null}})
    const r=privateTurn(args)
    assert.ok(r.prompt.length<=baseline.prompt.length)
    assert.equal(r.window?.count,1)
    assert.equal(r.window.apply,undefined)
    return r.window
  }
  const first=turn(),[[ref,title]]=menu(first)
  assert.equal(menu(turn())[0][1],title)
  assert.equal(first.pick([ref]),null)
  first.delivered()
  const next=turn()
  assert.notEqual(menu(next)[0][1],title)
  assert.equal(first.pick([menu(next)[0][0]]),null)
  const pick=first.pick([ref])
  assert.equal(pick(scope).length,1)
  assert.equal(pick(scope),null)
})
