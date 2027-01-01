import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import vm from 'node:vm'
const src=readFileSync(new URL('../lib/management-console.js',import.meta.url),'utf8')
const block=src.slice(src.indexOf('  const skillLearningEdits='),src.indexOf('  const skillLearningVersion='))
const edits=vm.runInNewContext(block+'\nskillLearningEdits')
const plain=value=>JSON.parse(JSON.stringify(value))
test('history text survives either projection including repeated words, emoji and combined marks',()=>{
 for(const [a,b] of [['','鱼'],['雾中来',''],['风 吹过\n树梢','风又吹过\n树梢'],['👩‍🎨','🌈'],['海'.repeat(1200),'海'.repeat(1199)+'风'],['ááb','áb'],['<img src=x>','<script>']]){
  const changes=edits(a,b)
  assert.equal(changes.filter(c=>c.op!=='removed').map(c=>c.value).join(''),b)
  assert.equal(changes.filter(c=>c.op!=='added').map(c=>c.value).join(''),a)
 }
 assert.equal(edits('👩‍🎨','鱼').length,2)
 assert.deepEqual(plain(edits('没有变','没有变').map(c=>c.op)),['same','same','same'])
})
test('duplicate strokes and reordered drawings retain their own indices; the original arrays stay intact',()=>{
 const x=[[0,0],[256,256]],y=[[99,128],[16,42]],a=[x,x,y],b=[y,x,y]
 const orig=JSON.stringify([a,b])
 const diff=plain(edits(a,b,true))
 assert.deepEqual(diff.filter(c=>c.before).map(c=>c.before),[1,2,3])
 assert.deepEqual(diff.filter(c=>c.after).map(c=>c.after),[1,2,3])
 assert.equal(diff.filter(c=>c.op==='same').length,2)
 assert.equal(JSON.stringify([a,b]),orig)
 assert.deepEqual(plain(edits([x],[y],true)).map(c=>c.op),['removed','added'])
})
test('only changed work fields are rendered, non-markup text and optional fields stay distinct',()=>{
 const calls=[]
 const node=(tag,text='')=>({tag,text,appendChild(item){calls.push(item)}})
 const context={node,add:(p,...items)=>{items.forEach(e=>p.appendChild(e));return p}}
 const compare=vm.runInNewContext(block+'\nskillLearningComparison',context)
 compare(node('div'),{changedFields:['next','thought','review'],thought:'private',review:'<b>hello</b>'},{kind:'text',next:'<img>',thought:'SECRET'})
 assert.equal(calls.filter(c=>c.text==='未填写').length,2)
 assert.ok(calls.some(c=>c.tag==='ins'&&c.text==='<img>'))
 assert.ok(calls.some(c=>c.tag==='del'&&c.text==='<b>hello</b>'))
 assert.doesNotMatch(JSON.stringify(calls),/private|SECRET/)
})

const studioBlock=src.slice(src.indexOf('  let skillLearningView='),src.indexOf('  const loadSkillLearning='))
test('skills filters by goal, guidance and status without searching private sources or damaged rows',()=>{
 const matches=vm.runInNewContext(studioBlock+'\nstudyMatches')
 const a={id:2,title:'星图',goal:'Read NORTH',status:'active',sources:[{excerpt:'hidden'}]}
 const b={id:3,title:'回声',guidance:'先去海边',status:'paused',reference:{label:'虚构形象',edition:'版画集',aliases:['小帽子']},artifact:{name:'阴影稿'}}
 const c={id:4,title:'海边的浪',status:'shelved'}
 const rows=Object.freeze([a,b,c,{unreadable:true,title:'海边'}])
 for(const query of ['虚构形象','版画集','小帽子','阴影稿'])assert.deepEqual(matches(rows,query,'all'),[b])
 assert.deepEqual(matches(rows,' north ','all'),[a])
 assert.deepEqual(matches(rows,'海边','rest'),[b,c])
 assert.deepEqual(matches(rows,'','active'),[a])
 assert.deepEqual(matches(rows,'hidden','all'),[])
 assert.deepEqual(matches([...rows,{...a,id:5,learningTrack:'skill'}],'','skill').map(x=>x.id),[5])
 assert.deepEqual(matches(rows,'','research').map(x=>x.id),[])
 assert.deepEqual(matches(rows,'','unclassified').map(x=>x.id),[2,3,4])
})
test('desktop selection and mobile selector share numeric project identity and clear on scope changes',async()=>{
 const node=(tag,text='',kind='')=>({
  tag,text,kind,children:[],dataset:{},classList:{add(){}},listeners:{},get options(){return this.children},prepend(el){this.children.unshift(el)},
  appendChild(el){this.children.push(el)},replaceChildren(...items){this.children=items},
  setAttribute(key,value){this[key]=value},addEventListener(name,fn){this.listeners[name]=fn},
  querySelector(){return null}
 })
 const add=(el,...items)=>{for(const item of items)if(item)el.appendChild(item);return el}
 const mount=node('main')
 const actions=[]
 const context={$:id=>node('div',id),node,add,btn:(text,click)=>Object.assign(node('button',text),{click}),info:text=>node('p',text),skillLearningContent:mount,mobileViewOnly:false}
 const render=vm.runInNewContext(studioBlock+'\nrenderStudy',context)
 const data={enabled:true,workspaceReady:true,projects:[51,22].map(id=>({id,status:'active',learningTrack:'skill',title:'学习'+id,goal:'目标',sources:[]}))}
 const find=(root,predicate)=>predicate(root)?root:root.children.map(el=>find(el,predicate)).find(Boolean)
 const draw=scope=>{
  mount.replaceChildren();render(data,true,x=>actions.push(x),()=>true,scope,4)
  const choices=find(mount,el=>el.tag==='select'&&el['aria-label']==='选择课题')
  const list=find(mount,el=>el.kind==='studio-list')
  return {choices,list}
 }
 const {choices,list}=draw('a')
 assert.equal(list.children[0]['aria-pressed'],'true')
 choices.selectedIndex=1;choices.onchange()
 assert.equal(list.children[1]['aria-pressed'],'true')
 assert.equal(draw('a').list.children[1]['aria-pressed'],'true')
 assert.equal(draw('b').list.children[0]['aria-pressed'],'true')
 Object.assign(data,{enabled:true,sessionImages:true,cleanupPending:1})
 Object.assign(data.projects[0],{sessionPictureRequested:true,sessionImageMessage:'宿主读取附件失败。'})
 Object.assign(data.projects[0],{frames:[{}],ownerPicture:{size:80},otherPictures:[{size:90}]})
 draw('b')
 const sources=find(mount,el=>el.dataset.section==='sources')
 assert.equal(sources.text,'资料 · 3')
 sources.listeners.click()
 assert.ok(find(mount,el=>el.text.includes('宿主读取附件失败')))
 await find(mount,el=>el.text==='重试清理').click()
 assert.deepEqual(plain(actions),[{op:'retryCleanup'}])
 assert.ok(find(mount,el=>el.text.startsWith('本机参考图 2')))
 assert.ok(find(mount,el=>el.text==='查看 1 张分镜'))
 assert.equal(find(mount,el=>el.text==='还没有收录资料'),undefined)
})

test('主会话回执在零课题时可见，临时自述需明确提交，带图建议仅传服务端令牌',async()=>{
 const node=(tag,text='',kind='')=>({
   tag,text,kind,children:[],dataset:{},classList:{add(){}},listeners:{},get options(){return this.children},prepend(el){this.children.unshift(el)},
   appendChild(e){this.children.push(e)},replaceChildren(...items){this.children=items},
   setAttribute(k,v){this[k]=v},addEventListener(k,fn){this.listeners[k]=fn},
   focus(){},removeAttribute(){},showModal(){this.open=true},querySelector(){return null}
 })
 const add=(e,...items)=>{items.filter(Boolean).forEach(x=>e.appendChild(x));return e}
 const root=node('main')
 const context={$:id=>node('div',id),node,add,btn:(text,run)=>Object.assign(node('button',text),{run}),info:text=>node('p',text),
   formatLocalTime:String,skillLearningContent:root,mobileViewOnly:false}
 const render=vm.runInNewContext(studioBlock+'\nObject.assign(renderStudy,{role:()=>{skillLearningView.draft={kind:\"role\"}}})',context)
 const find=(el,p)=>p(el)?el:el.children.map(x=>find(x,p)).find(Boolean)
 const byText=(s,el=root)=>find(el,x=>x.text===s)
 const saved=[]
 const recentActivity=[
   {kind:'video',at:1,state:'busy',occupied:'向量模型启动',speech:'asr-success'},
   {kind:'instant',at:2,state:'reported',title:'轮廓',detail:'没有清晰的画面'},
   {kind:'video',at:3,state:'seen',bvid:'BV1abc234567',replay:true,token:'opaque'}]
 let refresh
 const draw=archive=>{
   root.replaceChildren()
   refresh=render({enabled:true,workspaceReady:true,bili:true,archive,projects:[],recentActivity},false,x=>saved.push(plain(x)),()=>true,'account',2)
 }
 draw(false)
 assert.ok(byText('还没有学习课题'))
 assert.ok(find(root,x=>x.text.includes('等待向量模型启动结束')&&x.text.includes('取得语音转写')))
 assert.equal(byText('带图提学习建议'),undefined)
 await byText('转为学习建议').run()
 assert.equal(saved.length,0)
 await byText('提交建议').listeners.click()
 assert.equal(saved.length,0)
 find(root,x=>x.tag==='select'&&x['aria-label']==='课题轨道').value='skill'
 await byText('提交建议').listeners.click()
 assert.equal(saved[0].learningTrack,'skill');assert.equal(saved[0].title,'轮廓');assert.equal(saved[0].goal,'没有清晰的画面')
 draw(true)
 await byText('带图提学习建议').run()
 const dialog=find(root,x=>x.tag==='dialog')
 const label=text=>find(dialog,x=>x.tag==='label'&&x.children[0]?.text===text).children[1]
 label('想学什么').value='视角';label('希望她能解决什么问题').value='对照两张图';label('课题轨道').value='research'
 await byText('提交建议',dialog).listeners.click()
 assert.equal(saved[1].replayToken,'opaque')
 assert.equal(JSON.stringify(saved).includes('BV1'),false)
 let respond,reads=0
 context.document={hidden:false}
 context.request=(path,body,opts)=>{
   assert.equal(path,'/local-skill-learning?activity=1');assert.equal(body,undefined);assert.equal(opts.background,true)
   reads++;return new Promise(resolve=>{respond=resolve})
 }
 const scope={cancelled:false}
 // A focused editor must retain its draft while the activity panel updates.
 root.querySelector=selector=>selector.includes('dialog[open]')?dialog:null
 let reloads=0
 context.loadSkillLearning=async()=>{reloads++}
 const pending=refresh(scope);await refresh(scope);assert.equal(reads,1)
 respond({recentActivity:[{kind:'search',state:'empty',at:9}],localLifePlansRevision:'account',revision:3})
 await new Promise(r=>setImmediate(r));assert.equal(reads,2)
 assert.ok(byText('没有搜索结果'));assert.equal(label('想学什么').value,'视角')
 scope.cancelled=true
 respond({recentActivity,localLifePlansRevision:'account',revision:3})
 await pending
 assert.ok(byText('没有搜索结果'));assert.equal(byText('带图提学习建议'),undefined)
 assert.equal(reloads,0)
 root.querySelector=()=>null;root.querySelectorAll=()=>[]
 const free=refresh({cancelled:false})
 respond({recentActivity,localLifePlansRevision:'account',revision:4})
 await free
 assert.equal(reloads,1)
 render.role();draw(true)
 const roleDialog=find(root,x=>x.tag==='dialog')
 const save=byText('保存角色档案',roleDialog)
 await save.listeners.click()
 assert.equal(saved.length,2)
 const fill=(label,value)=>{find(roleDialog,x=>x.tag==='label'&&x.children[0]?.text===label).children[1].value=value}
 fill('角色名或自定义代号','小白蛙');fill('辨识特征与画法','戴一顶蓝帽');fill('课题轨道','skill')
 await save.listeners.click()
 assert.equal(saved[2].title,'小白蛙');assert.match(saved[2].goal,/辨认/)
 assert.equal(saved[2].term,'');assert.equal(saved[2].reference.features,'戴一顶蓝帽')
})
