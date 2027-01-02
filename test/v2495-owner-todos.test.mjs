import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createOwnerTodoEngine} from '../lib/owner-todos.mjs'

const BV='BV19SJi6VEj1'
const mk=()=>mkdtempSync(join(tmpdir(),'dafeiyu-v2495-todos-'))

test('收到视频推荐自动变成只读观看待办，并且重复轮询不会重复创建',()=>{
 const home=mk();let now=Date.parse('2026-10-27T10:00:00Z')
 try{
  const todos=createOwnerTodoEngine({dataDir:home,now:()=>now})
  const first=todos.syncRecommendations([{bvid:BV,uid:'12345',at:now,source:'B站私信分享'}])
  assert.equal(first.added,1)
  const rows=todos.list();assert.equal(rows.length,1);assert.equal(rows[0].type,'watch_video');assert.equal(rows[0].source,'recommendation');assert.equal(rows[0].ownerAuthorized,false)
  assert.equal(todos.syncRecommendations([{bvid:BV,uid:'12345',at:now,source:'B站私信分享'}]).added,0)
  assert.match(readFileSync(join(home,'owner-todos.json'),'utf8'),/watch_video/)
 }finally{rmSync(home,{recursive:true,force:true})}
})

test('待办校验拒绝无效 BV/UID；自己的空间与通知任务无需目标',()=>{
 const home=mk();try{
  const todos=createOwnerTodoEngine({dataDir:home})
  assert.equal(todos.add({type:'watch_video',bvid:'BVbad'}).ok,false)
  assert.equal(todos.add({type:'inspect_creator_videos',uid:'0'}).ok,false)
  assert.equal(todos.add({type:'inspect_my_space'}).ok,true)
  assert.equal(todos.add({type:'check_notifications'}).ok,true)
  assert.equal(todos.add({type:'comment_video',bvid:BV,text:''}).ok,false)
  assert.equal(todos.add({type:'comment_video',bvid:BV,text:'这条视频挺有意思',ownerAuthorized:true}).ok,true)
  assert.equal(todos.add({type:'dm_friend',uid:'12345',text:'你好',ownerAuthorized:true}).ok,true)
  assert.equal(todos.add({type:'dm_friend',uid:'12345',text:'x'.repeat(451),ownerAuthorized:true}).ok,false)
  assert.doesNotMatch(JSON.stringify(todos.status()),/你好/,'管理中心状态接口不应返回待办正文')
 }finally{rmSync(home,{recursive:true,force:true})}
})

test('只读待办可执行并记录完成；写入结果不确定时禁止自动重试',async()=>{
 const home=mk();try{
  const todos=createOwnerTodoEngine({dataDir:home})
  const read=todos.add({type:'watch_video',bvid:BV}).item
  const ok=await todos.run(read.id,async()=>({ok:true,summary:'已读取视频'}))
  assert.equal(ok.ok,true);assert.equal(ok.item.status,'done');assert.equal(ok.result.summary,'已读取视频')
  const write=todos.add({type:'like_video',bvid:BV,ownerAuthorized:true}).item
  const failed=await todos.run(write.id,async()=>({ok:false,uncertain:true,error:'平台回执不确定'}))
  assert.equal(failed.item.status,'uncertain')
  let retried=false;const retry=await todos.run(write.id,async()=>{retried=true;return {ok:true}})
  assert.equal(retry.ok,false);assert.equal(retried,false)
 }finally{rmSync(home,{recursive:true,force:true})}
})

test('延期任务在计划时间前不会进入择机上下文，到期后重新出现',()=>{
 const home=mk();let now=Date.parse('2026-10-27T10:00:00Z')
 try{
  const todos=createOwnerTodoEngine({dataDir:home,now:()=>now})
  const task=todos.add({type:'inspect_my_space'}).item
  assert.equal(todos.update(task.id,'defer',{dueAt:now+3600000}).ok,true)
  assert.equal(todos.context().length,0)
  now+=3600001;assert.equal(todos.context().length,1)
 }finally{rmSync(home,{recursive:true,force:true})}
})

import {listChosenOwnerTodos,updateChosenOwnerTodo} from '../lib/owner-todos.mjs'
test('dev40 chosen todo controls reject another account, stale receipt and fake completion',()=>{
 const home=mk();try{let t=Date.now();const engine=createOwnerTodoEngine({dataDir:home,now:()=>t});const one=engine.add({type:'watch_video',bvid:BV});const two=engine.add({type:'inspect_my_space'});assert.ok(one.ok&&two.ok);const allowed=row=>row.id===one.item.id;const [row]=listChosenOwnerTodos(engine,allowed);assert.equal(row.id,one.item.id);assert.equal(listChosenOwnerTodos(engine,allowed).length,1);assert.equal(updateChosenOwnerTodo(engine,allowed,{id:two.item.id,action:'dismiss'}).ok,false);assert.equal(updateChosenOwnerTodo(engine,allowed,{id:row.id,action:'done'}).ok,false);assert.equal(updateChosenOwnerTodo(engine,allowed,{id:row.id,action:'defer',updatedAt:row.updatedAt-1}).ok,false);t++;assert.equal(updateChosenOwnerTodo(engine,allowed,{id:row.id,action:'defer',updatedAt:row.updatedAt},t).ok,true)
 }finally{rmSync(home,{recursive:true,force:true})}
})

test('已授权写待办只承认原 running 尝试和原精确参数，撤销后不能派发',()=>{
 const home=mk();try{
  const e=createOwnerTodoEngine({dataDir:home})
  const task=e.add({type:'comment_video',bvid:BV,text:'原正文',ownerAuthorized:true}).item
  const attempt=e.begin(task.id).item
  assert.equal(e.isCurrentAttempt(attempt),true)
  assert.equal(e.isCurrentAttempt({...attempt,text:'替换正文'}),false)
  assert.equal(e.isCurrentAttempt({...attempt,bvid:'BV1abc234567'}),false)
  assert.equal(e.isCurrentAttempt({...attempt,attemptId:'stale'}),false)
  assert.equal(e.isCurrentAttempt({...attempt,ownerAuthorized:false}),false)
  assert.equal(e.update(task.id,'dismiss').ok,true)
  assert.equal(e.isCurrentAttempt(attempt),false)
 }finally{rmSync(home,{recursive:true,force:true})}
})

test('dev107 persisted admission checks exact offered row under original lock',async()=>{
 const home=mk();try{
  const a=createOwnerTodoEngine({dataDir:home}),b=createOwnerTodoEngine({dataDir:home})
  const task=a.add({type:'watch_video',bvid:BV}).item,version=JSON.stringify(task);let executed=0
  b.update(task.id,'defer',{note:'新安排',dueAt:Date.now()+60000})
  const r=await a.run(task.id,async()=>{executed++;return {ok:true}},{guard:row=>JSON.stringify(row)===version})
  assert.equal(r.stale,true);assert.equal(executed,0);assert.equal(a.list()[0].attempts,0);assert.equal(a.list()[0].note,'新安排')
  const next=a.add({type:'inspect_my_space'}).item
  assert.equal((await a.run(next.id,async()=>{executed++;return {ok:true}},{guard:row=>JSON.stringify(row)===JSON.stringify(next)})).ok,true)
  assert.equal(executed,1)
 }finally{rmSync(home,{recursive:true,force:true})}
})

test('dev146 待办账本失效链接不允许重置队列',async t=>{
 const home=mk();try{const e=createOwnerTodoEngine({dataDir:home,getAccountUid:()=> '123'});assert.equal(e.add({type:'watch_video',bvid:BV}).created,true);rmSync(e.file)
 const {symlinkOrSkip}=await import('./test-platform-fixtures.mjs');const {lstatSync}=await import('node:fs');if(!symlinkOrSkip(t,join(home,'missing'),e.file))return
 assert.throws(()=>e.list());assert.throws(()=>e.add({type:'watch_video',bvid:'BV2222222222'}));assert.equal(lstatSync(e.file).isSymbolicLink(),true)
 }finally{rmSync(home,{recursive:true,force:true})}
})

test('production accepted-write adapters preserve no_retry into the durable TODO freeze',async()=>{
 const {runInNewContext}=await import('node:vm'),{WRITE_TODO_TYPES}=await import('../lib/owner-todos.mjs'),{confirmedOwnerCommentReceipt}=await import('../lib/owner-comment-receipt.mjs')
 const src=readFileSync(new URL('../index.js',import.meta.url),'utf8'),start=src.indexOf('  const executeOwnerTodo = async task => {'),end=src.indexOf("\n  tool({",start)
 assert.ok(start>=0&&end>start)
 const home=mk();let active,calls=0,response={ok:false,no_retry:true,error:'fixture uncertain'}
 try{
  const todos=createOwnerTodoEngine({dataDir:home,getAccountUid:()=> '123'})
  const run=runInNewContext(src.slice(start,end)+'\nexecuteOwnerTodo',{refreshCfg(){},cfg:{masterEnabled:true,commentDailyLimit:6,friendDirectory:'[]'},hasCredential:()=>true,platformReady:()=>true,WRITE_TODO_TYPES,readActionContext:{getStore:()=>({sourceId:active,galleryReadCurrent:()=>true})},accountBinding:{taskAllowed:()=>true},ownerTodos:todos,parseMaybeJson:x=>x,call:async(_name,_args,options)=>{assert.equal(options.isCurrent(),true);calls++;return response},lifeSocialWrite:(_channel,fn)=>fn(),normalizeFriendDirectory:()=>JSON.stringify([{uid:'456',dm:true}]),confirmedOwnerCommentReceipt})
  for(const type of ['follow_creator','unfollow_creator','comment_video','dm_friend']){
   const task=todos.add({type,bvid:BV,uid:'456',text:'fixture',ownerAuthorized:true}).item;active=task.id
   const out=await todos.run(task.id,run);assert.equal(out.result.uncertain,true,type);assert.equal(out.item.status,'uncertain',type)
   const prior=calls;assert.equal((await todos.run(task.id,run)).ok,false);assert.equal(calls,prior)
  }
  response={ok:false,error:'not attempted'};const next=todos.add({type:'comment_video',bvid:BV,text:'second fixture',ownerAuthorized:true}).item;active=next.id
  assert.equal((await todos.run(next.id,run)).item.status,'open');assert.equal(calls,5)
 }finally{rmSync(home,{recursive:true,force:true})}
})

test('待办旧锁与新版锁在进程退出后自动恢复，保留原待办并支持重入',async t=>{
 const {createTodoTransaction}=await import('../lib/life-plan-store.mjs')
 const {writeFileSync}=await import('node:fs')
 const dir=mk(),path=join(dir,'.owner-todos-write.lock')
 t.after(()=>rmSync(dir,{recursive:true,force:true}))
 const tx=createTodoTransaction({dataDir:dir}),saved=join(dir,'owner-todos.json')
 writeFileSync(saved,'{"version":1,"items":[{"id":"kept"}]}')
 for(const extra of [{},{token:'a'.repeat(32)}]){
   writeFileSync(path,JSON.stringify({pid:2147483640,at:Date.now(),...extra}))
   assert.equal(tx.withLock(()=>tx.withLock(()=>tx.info().pid)),process.pid)
   assert.equal(tx.info().held,false)
   assert.equal(JSON.parse(readFileSync(saved)).items[0].id,'kept')
 }
 writeFileSync(path,JSON.stringify({pid:process.pid,at:1}))
 assert.throws(()=>tx.withLock(()=>assert.fail()),/暂时忙/)
 assert.equal(tx.info().pid,process.pid)
})
