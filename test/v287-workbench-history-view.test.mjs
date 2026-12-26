import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import vm from 'node:vm'
const src=readFileSync(new URL('../lib/management-console.js',import.meta.url),'utf8')
const block=src.slice(src.indexOf('  const workbenchEdits='),src.indexOf('  const workbenchVersion='))
const edits=vm.runInNewContext(block+'\nworkbenchEdits')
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
 const compare=vm.runInNewContext(block+'\nworkbenchComparison',context)
 compare(node('div'),{changedFields:['next','thought','review'],thought:'private',review:'<b>hello</b>'},{kind:'text',next:'<img>',thought:'SECRET'})
 assert.equal(calls.filter(c=>c.text==='未填写').length,2)
 assert.ok(calls.some(c=>c.tag==='ins'&&c.text==='<img>'))
 assert.ok(calls.some(c=>c.tag==='del'&&c.text==='<b>hello</b>'))
 assert.doesNotMatch(JSON.stringify(calls),/private|SECRET/)
})

const studioBlock=src.slice(src.indexOf('  let studioView='),src.indexOf('  const loadWorkbench='))
test('workbench filters by goal, guidance and status without searching private sources or damaged rows',()=>{
 const matches=vm.runInNewContext(studioBlock+'\nstudyMatches')
 const a={id:2,title:'星图',goal:'Read NORTH',status:'active',sources:[{excerpt:'hidden'}]}
 const b={id:3,title:'回声',guidance:'先去海边',status:'paused'}
 const c={id:4,title:'海边的浪',status:'shelved'}
 const rows=Object.freeze([a,b,c,{unreadable:true,title:'海边'}])
 assert.deepEqual(matches(rows,' north ','all'),[a])
 assert.deepEqual(matches(rows,'海边','rest'),[b,c])
 assert.deepEqual(matches(rows,'','active'),[a])
 assert.deepEqual(matches(rows,'hidden','all'),[])
})
test('desktop selection and mobile selector share numeric project identity and clear on scope changes',()=>{
 const node=(tag,text='',kind='')=>({
  tag,text,kind,children:[],dataset:{},classList:{add(){}},listeners:{},
  appendChild(el){this.children.push(el)},replaceChildren(...items){this.children=items},
  setAttribute(key,value){this[key]=value},addEventListener(name,fn){this.listeners[name]=fn},
  querySelector(){return null}
 })
 const add=(el,...items)=>{for(const item of items)if(item)el.appendChild(item);return el}
 const mount=node('main')
 const context={node,add,btn:text=>node('button',text),info:text=>node('p',text),workbenchWorks:mount,mobileViewOnly:false}
 const render=vm.runInNewContext(studioBlock+'\nrenderStudy',context)
 const data={projects:[51,22].map(id=>({id,status:'active',title:'学习'+id,goal:'目标',sources:[]}))}
 const find=(root,predicate)=>predicate(root)?root:root.children.map(el=>find(el,predicate)).find(Boolean)
 const draw=scope=>{
  mount.replaceChildren();render(data,true,()=>{},()=>true,scope,4)
  const choices=find(mount,el=>el.tag==='select')
  const list=find(mount,el=>el.kind==='studio-list')
  return {choices,list}
 }
 const {choices,list}=draw('a')
 assert.equal(list.children[0]['aria-pressed'],'true')
 choices.selectedIndex=1;choices.onchange()
 assert.equal(list.children[1]['aria-pressed'],'true')
 assert.equal(draw('a').list.children[1]['aria-pressed'],'true')
 assert.equal(draw('b').list.children[0]['aria-pressed'],'true')
})
