import test from 'node:test'
import assert from 'node:assert/strict'
import {createAutomaticSessionScope} from '../lib/session-integration-policy.mjs'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {spawnSync} from 'node:child_process'
import {createMemeLearning,recordSelectedMemeTitle} from '../lib/meme-learning.mjs'
import {readReplyMemeSnapshot,createInteractionMemeLookup} from '../lib/interaction-meme-memory.mjs'
const row=(id,bvid,name='奶蛙')=>({id,bvid,name,evidence:'真实评论文字',evidence_type:'评论'})
test('跨视频反思至少两个真实 BV，使用已有 observation ID 才能提交',async()=>{
  let captured=[],calls=0
  const engine=createMemeLearning({getConfig:()=>({masterEnabled:true,memeMemoryEnabled:true}),read:async()=>({ok:true,rows:[row(1,'BV1ab2345678'),row(2,'BV1cd2345678'),row(3,'BV1ef2345678','无关名称')]}),invokeModel:async()=>{calls++;return JSON.stringify({entries:[{name:'奶蛙',kind:'角色',meaning:'来自不同视频的角色形象线索，出处仍待核实',observation_ids:[1,2]},{name:'奶蛙',kind:'梗',meaning:'伪造的不可验证引用内容',observation_ids:[2,999]}]})},commit:async p=>{captured=p.entries;return {ok:true,created:p.entries.length}}})
  const x=await engine.reflect({force:true})
  assert.equal(x.created,1)
  assert.equal(calls,1)
  assert.equal(captured[0].kind,'角色')
  assert.deepEqual(captured[0].observation_ids,[1,2])
})
test('不足两个不同 BV 的线索不会调用语义模型，关闭时不调用',async()=>{
  let calls=0,active=true
  const engine=createMemeLearning({getConfig:()=>({masterEnabled:true,memeMemoryEnabled:active}),read:async()=>({ok:true,rows:[row(1,'BV1ab2345678'),row(2,'BV1ab2345678')]}),invokeModel:async()=>{calls++;return '{}'},commit:async()=>({ok:true})})
  assert.equal((await engine.reflect()).skipped,'insufficient-cross-video-evidence')
  active=false
  assert.equal((await engine.reflect()).skipped,'disabled')
  assert.equal(calls,0)
})

test('通用 Day 和栏目标题不能进入梗学习模型，但仍供主人查看线索',async()=>{
 const rows=[{id:1,bvid:'BV19SJi6VEj1',name:'Day 1',evidence_type:'标题',evidence:'【Day 1】...'},
  {id:2,bvid:'BV1ab2345678',name:'Day 1',evidence_type:'标题',evidence:'【Day 1】...'}]
 let calls=0
 const engine=createMemeLearning({getConfig:()=>({masterEnabled:true,memeMemoryEnabled:true}),read:async()=>({ok:true,rows,pending:2}),invokeModel:async()=>{calls++;return '{}'},commit:async()=>({ok:true})})
 const status=await engine.status();assert.equal(status.pendingTitleHints.length,1)
 assert.equal(status.pendingTitleHints[0].sources.length,2)
 assert.equal((await engine.reflect({force:true})).skipped,'insufficient-cross-video-evidence')
 assert.equal(calls,0)
})


test('dev.24 memory foundation preserves read-only meme status but blocks autonomous reflection including force',async()=>{
 let reads=0,models=0,commits=0
 const engine=createMemeLearning({automaticSession:createAutomaticSessionScope(()=>({mode:'memory-foundation',revision:1})),getConfig:()=>({masterEnabled:true,memeMemoryEnabled:true}),read:async()=>{reads++;return {ok:true,rows:[]}},invokeModel:async()=>{models++;return '{}'},commit:async()=>{commits++;return {ok:true}}})
 assert.equal((await engine.reflect({force:true})).skipped,'session-integration-paused');assert.equal(reads,0)
 assert.equal((await engine.status()).ok,true);assert.equal(reads,1);assert.equal(models+commits,0)
})
test('dev.24 stale meme reads and models do not commit or consume interval; admitted commits settle',async()=>{
 let policy={mode:'autonomous-life',revision:0},phase='read',models=0,commits=0
 const change=()=>{policy={mode:'memory-foundation',revision:policy.revision+1};policy={mode:'autonomous-life',revision:policy.revision+1}}
 const engine=createMemeLearning({automaticSession:createAutomaticSessionScope(()=>policy),getConfig:()=>({masterEnabled:true,memeMemoryEnabled:true}),read:async()=>{if(phase==='read')change();return {ok:true,rows:[row(1,'BV1ab2345678'),row(2,'BV1cd2345678')]}},invokeModel:async()=>{models++;if(phase==='model')change();return JSON.stringify({entries:[{name:'奶蛙',kind:'角色',meaning:'来自不同视频的真实线索，含义仍待核实',observation_ids:[1,2]}]})},commit:async()=>{commits++;change();return {ok:true,created:1}}})
 assert.equal((await engine.reflect()).skipped,'session-integration-paused');assert.equal(models,0)
 phase='model';assert.equal((await engine.reflect()).skipped,'session-integration-paused');assert.equal(commits,0);assert.equal((await engine.status()).lastRunAt,0)
 phase='commit';assert.equal((await engine.reflect()).created,1);assert.equal(commits,1);assert.ok((await engine.status()).lastRunAt>0)
})


test('native selected titles reach the original SQLite reflection, never stale or unrecorded picks',async()=>{
 const home=mkdtempSync(join(tmpdir(),'fish-native-meme-'))
 const script=fileURLToPath(new URL('../lib/meme-learning-admin.py',import.meta.url))
 const call=(mode,payload)=>{const r=spawnSync(process.env.PYTHON||'python',[script,home,mode],{input:JSON.stringify(payload||{}),encoding:'utf8',timeout:10000});assert.equal(r.status,0,r.stderr);return JSON.parse(r.stdout)}
 let current=true,enabled=true,modelCalls=0
 const getConfig=()=>({masterEnabled:true,memeMemoryEnabled:enabled})
 const observe=payload=>call('observe',payload)
 const select=(bvid,receipt={ok:true,recorded_selection:true})=>recordSelectedMemeTitle({bvid,title:'【奶蛙】真实入选',receipt,isCurrent:()=>current,getConfig,observe})
 try{
  assert.equal(await select('BV1234567890',{ok:true,recorded_selection:false}),null)
  current=false;assert.equal(await select('BV1234567890'),null);current=true
  enabled=false;assert.equal(await select('BV1234567890'),null);enabled=true
  for(const bv of ['BV1234567890','BV1234567891','BV1234567892'])assert.equal((await select(bv)).added,1)
  assert.equal((await select('BV1234567892')).added,0)
  const engine=createMemeLearning({getConfig,read:()=>call('list'),invokeModel:async()=>{modelCalls++;const ids=call('list').rows.map(r=>r.id);return JSON.stringify({entries:[{name:'奶蛙',kind:'角色',meaning:'三个真实视频标题均出现此名称，具体含义待核实。',observation_ids:ids}]})},commit:p=>call('commit',p)})
  assert.deepEqual(await engine.reflect({force:true}),{ok:true,created:1,reviewed:3})
  assert.equal(modelCalls,1);assert.equal(call('list').pending,0)
  const lookup=createInteractionMemeLookup({dataDir:home,readEntries:()=>readReplyMemeSnapshot({python:process.env.PYTHON||'python',script:fileURLToPath(new URL('../lib/meme-memory-admin.py',import.meta.url)),dataDir:home})})
  const [context]=await lookup.forBatch([{kind:'comment',text:'奶蛙 奶蛙'}]);assert.match(context,/奶蛙/);assert.match(context,/待核实/)
 }finally{rmSync(home,{recursive:true,force:true})}
})

test('meme reflection rechecks the existing switch after the model and binds actual observations',async()=>{
 let enabled=true,commits=0
 const rows=[row(1,'BV1ab2345678'),row(2,'BV1cd2345678')].map(r=>({...r,created_at:'2026-12-13'}))
 const engine=createMemeLearning({getConfig:()=>({masterEnabled:true,memeMemoryEnabled:enabled}),read:async()=>({ok:true,rows}),invokeModel:async()=>{enabled=false;return JSON.stringify({entries:[{name:'奶蛙',kind:'角色',meaning:'真实评论中出现的角色线索，仍待核实',observation_ids:[1,2]}]})},commit:async()=>{commits++;return {ok:true}}})
 assert.equal((await engine.reflect({force:true})).skipped,'disabled');assert.equal(commits,0)
 enabled=true;let payload
 const other=createMemeLearning({getConfig:()=>({masterEnabled:true,memeMemoryEnabled:true}),read:async()=>({ok:true,rows}),invokeModel:async()=>JSON.stringify({entries:[{name:'奶蛙',kind:'角色',meaning:'真实评论中出现的角色线索，仍待核实',observation_ids:[1,2]}]}),commit:async p=>{payload=p;return {ok:true}}})
 assert.equal((await other.reflect({force:true})).ok,true);assert.deepEqual(payload.observations,rows)
})
