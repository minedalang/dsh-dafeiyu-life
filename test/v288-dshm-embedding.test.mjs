import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {tmpdir} from 'node:os'
import {EventEmitter,once} from 'node:events'
import {PassThrough} from 'node:stream'
import {setTimeout as sleep} from 'node:timers/promises'
import {probeDshmEmbedding,createDshmEmbeddingSession,checkedVector} from '../lib/dshm-embedding.mjs'
import {createEmbeddingRuntimeManager} from '../lib/embedding-runtime-manager.mjs'
import {createEmbeddingMemoryIndex} from '../lib/embedding-memory-index.mjs'

const root=resolve('fixture-host'),host={python:join(root,'bin','python3'),site:join(root,'py-site')}
test('embedding discovery requires a host site and isolated import, ignores PATH and ambient package overrides',()=>{
 const env={DSHM_SANDBOX_HOME:root,PATH:'/untrusted',PYTHONPATH:'/untrusted',LLAMA_CPP_LIB_PATH:'/untrusted',BILI_COOKIE:'secret'}
 const run=(bin,args,opts)=>{
  assert.equal(bin,host.python);assert.equal(opts.shell,false)
  assert.deepEqual(args.slice(0,3),['-I','-B','-S'])
  assert.deepEqual(args.slice(-2),[host.site,'--probe'])
  for(const k of ['PYTHONPATH','BILI_COOKIE','LLAMA_CPP_LIB_PATH'])assert.equal(opts.env[k],undefined)
  return {status:0,stdout:'DSHM_EMBEDDING_V1\n'}
 }
 assert.deepEqual(probeDshmEmbedding({env,exists:()=>true,run}),host)
 for(const bad of ['', 'relative',resolve('/')]){
  assert.equal(probeDshmEmbedding({env:{...env,DSHM_SANDBOX_HOME:bad},exists:()=>true,run}),null)
 }
 for(const result of [{status:126,stdout:'DSHM_EMBEDDING_V1'},{status:0,stdout:'wrong'}]){
  assert.equal(probeDshmEmbedding({env,exists:()=>true,run:()=>result}),null)
 }
})

function fixture(t,{idleMs=30000,reply,current=()=>true}={}){
 const events=new EventEmitter(),sent=[],children=[],failures=[]
 let hashes=0
 const session=createDshmEmbeddingSession({host,dimension:2,idleMs,modelPath:join(root,'model.gguf'),
  verify:async()=>{hashes++},assertCurrent(){if(!current())throw Error('stale')},onFailure:s=>failures.push(s),
  spawnImpl:(bin,args,opts)=>{
   assert.equal(bin,host.python);assert.equal(opts.shell,false);assert.deepEqual(opts.stdio,['pipe','pipe','ignore'])
   const child=Object.assign(new EventEmitter(),{pid:17,exitCode:null,signalCode:null,stdin:new PassThrough(),stdout:new PassThrough()})
   child.kill=signal=>{if(child.signalCode)return;child.signalCode=signal;queueMicrotask(()=>{child.emit('exit');child.emit('close')})}
   children.push(child)
   child.stdin.on('data',buf=>{
    const {id,text}=JSON.parse(buf.toString())
    assert.equal(args.includes(text),false)
    sent.push(text);events.emit('request',text)
    const normal=JSON.stringify({id,embedding:id===1?[1,0]:[0,1]})+'\n'
    const data=reply?reply(id,normal,child):normal
    if(data)setImmediate(()=>{child.stdout.write(data.slice(0,3));child.stdout.write(data.slice(3))})
   })
   return child
  }})
 t.after(()=>session.stopAndWait())
 return {events,session,children,sent,failures,hashes:()=>hashes}
}
test('single-file inference, parking, revalidation and fresh self-tests before wake',async t=>{
 const {session,children,sent,hashes}=fixture(t,{idleMs:15})
 const [a,b]=await Promise.all([session.submit(['甲','乙']),session.submit(['丙'])])
 assert.deepEqual(sent.slice(2),['甲','乙','丙']);assert.equal(a.length,2);assert.equal(b.length,1)
 assert.equal(children.length,1)
 for(let i=0;i<50&&!session.standby();i++)await sleep(10)
 assert.ok(session.ready()&&session.standby()&&!session.running())
 await session.submit(['丁'])
 assert.equal(children.length,2);assert.equal(hashes(),2);assert.deepEqual(sent.slice(5,7),sent.slice(0,2))
 await session.stopAndWait();await assert.rejects(session.submit(['不得执行']))
 assert.equal(sent.at(-1),'丁')
})
for(const [name,invalid] of Object.entries({short:'{"id":4,"embedding":[1]}\n',zero:'{"id":4,"embedding":[0,0]}\n',
 stale:'{"id":1,"embedding":[1,0]}\n',broken:'private-output\n',overflow:'x'.repeat(65537),extra:'{}\n{}\n'})){
 test('no partial embeddings or replay after '+name,async t=>{
  const {session,sent,failures}=fixture(t,{reply:(id,normal)=>id===4?invalid:normal})
  await assert.rejects(session.submit(['一','二','三']))
  assert.equal(sent.length,4);assert.equal(session.ready(),false)
  assert.equal(failures.length,1);assert.doesNotMatch(failures[0],/private-output/)
 })
}
test('non-numeric, zero and Float32-overflow vectors and a constant model are rejected',async t=>{
 for(const bad of [[1,null],['1',1],[0,0],[Infinity,1],[1e100,1]])assert.throws(()=>checkedVector(bad,2))
 const {session,sent}=fixture(t,{reply:(id,normal)=>normal.replace('[0,1]','[1,0]')})
 await assert.rejects(session.submit(['不得传入']),/恒定/)
 assert.equal(sent.length,2)
})
test('stop cancels a blocked read, prevents queued work and confirms close',async t=>{
 const {session,sent,events,children}=fixture(t,{reply:(id,normal)=>id===3?null:normal})
 await session.submit([])
 const waiting=once(events,'request'),first=assert.rejects(session.submit(['甲'])),next=assert.rejects(session.submit(['乙']))
 await waiting;await session.stopAndWait();await Promise.all([first,next])
 assert.equal(children.length,1);assert.equal(session.running(),false);assert.equal(sent.at(-1),'甲')
})
test('changed scope during self-test never dispatches the pending document',async t=>{
 let live=true
 const {session,sent}=fixture(t,{current:()=>live,reply:(id,normal)=>{if(id===2)live=false;return normal}})
 await assert.rejects(session.submit(['正文']),/stale/);assert.equal(sent.length,2)
})
function temp(t){
 const d=mkdtempSync(join(tmpdir(),'dshm-semantic-'));t.after(()=>rmSync(d,{recursive:true,force:true}));return d
}
test('host binding does not imply vision, model integrity or running inference',async t=>{
 const manager=createEmbeddingRuntimeManager({dataDir:temp(t),hostOnly:true,cpuOnly:true,hostEmbedding:host,
   spawnImpl:()=>assert.fail(),fetchImpl:()=>assert.fail()})
 t.after(()=>manager.shutdown())
 const status=await manager.inspect(),vision=await manager.visionStatus()
 assert.equal(status.runtime.source,'dshm-llama-cpp');assert.equal(status.server.ready,false)
 assert.equal(vision.runtime.installed,false);assert.equal(vision.supported,false)
 assert.throws(()=>manager.runVision('install','qwen3.5-2b'),/不支持视觉/)
 await assert.rejects(manager.start(),/尚未安装/)
})
test('interrupted rebuild preserves only an unchanged committed index and refuses stale text',async t=>{
 const dataDir=temp(t),row={id:'memory:1',text:'晴天'},changed={...row,text:'雨天'}
 let fail=false
 const provider={embedDocuments:async()=>{if(fail)throw Error('interrupted');return [[1,0]]},embedQuery:async()=>[1,0]}
 const index=createEmbeddingMemoryIndex({dataDir,dimension:2,provider,logger:{warn(){}}})
 assert.ok((await index.sync([row])).ok);fail=true
 assert.equal((await index.rebuild([changed])).ok,false)
 assert.equal(index.status().ready,true);assert.equal(index.status().phase,'error')
 assert.equal((await index.search('阳光',[row],{readOnly:true})).items.length,1)
 assert.equal((await index.search('阳光',[changed],{readOnly:true})).items.length,0)
 writeFileSync(join(dataDir,'embedding-memory-index','manifest.json'),'{}')
 assert.equal((await index.rebuild([row])).ok,false);assert.equal(index.status().ready,false)
})

test('single-sequence indexing yields between documents without a partial commit on interruption',async t=>{
 const dataDir=temp(t),calls=[]
 const provider={documentBatchSize:1,embedQuery:async()=>[1,0],embedDocuments:async rows=>{
  calls.push(rows)
  if(calls.length===3)throw Error('interrupted')
  return [[1,0]]
 }}
 const make=()=>createEmbeddingMemoryIndex({dataDir,provider,dimension:2,logger:{warn(){}}})
 const index=make(),rows=['甲','乙','丙'].map((text,i)=>({id:'memory:'+i,text}))
 assert.ok((await index.sync(rows.slice(0,1))).ok)
 assert.equal((await index.sync(rows)).ok,false)
 assert.deepEqual(calls,[['甲'],['乙'],['丙']])
 const reopened=make();assert.ok(await reopened.initialize());assert.equal(reopened.status().indexed,1)
 assert.equal((await reopened.sync(rows)).embedded,2)
 assert.equal(reopened.status().indexed,3)
})

test('idle host reclaim requires a new hash and both self-tests, in-flight loss is never replayed',async t=>{
 const {session,children,sent,hashes,failures}=fixture(t)
 await session.submit(['之前的文本'])
 children[0].kill('SIGKILL')
 await sleep(10)
 assert.ok(session.ready()&&session.standby())
 await session.submit(['新文本'])
 assert.equal(hashes(),2)
 assert.deepEqual(sent.slice(3,5),sent.slice(0,2))
 assert.deepEqual(sent.filter(s=>s==='之前的文本'),['之前的文本'])
 assert.equal(failures.length,0)
 const x=fixture(t,{reply:(id,normal,c)=>{if(id===3){c.kill('SIGKILL');return null}return normal}})
 await assert.rejects(x.session.submit(['中断','不应发送']))
 await assert.rejects(x.session.submit(['不能复用']))
 assert.equal(x.sent.length,3)
 assert.equal(x.failures.length,1)
})
test('an aborted queued caller does not stop other semantic requests',async t=>{
 const {session,sent,failures,children}=fixture(t)
 const controller=new AbortController()
 const a=session.submit(['第一个'])
 const b=assert.rejects(session.submit(['已撤回'],controller.signal))
 const c=session.submit(['后续'])
 controller.abort()
 await Promise.all([a,b,c])
 assert.deepEqual(sent.slice(2),['第一个','后续'])
 assert.equal(children.length,1)
 assert.equal(failures.length,0)
})
