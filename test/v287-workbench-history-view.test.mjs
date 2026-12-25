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
