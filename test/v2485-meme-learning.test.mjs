import test from 'node:test'
import assert from 'node:assert/strict'
import {createAutomaticSessionScope} from '../lib/session-integration-policy.mjs'
import {mkdtempSync,rmSync,readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {spawnSync} from 'node:child_process'
import {createMemeLearning,recordSelectedMemeTitle,verifiedDescriptionObservation} from '../lib/meme-learning.mjs'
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
test('只有一个 BV 也能想，不能凭同源重复入库，关闭时不调用',async()=>{
  let calls=0,active=true
  const engine=createMemeLearning({getConfig:()=>({masterEnabled:true,memeMemoryEnabled:active}),read:async()=>({ok:true,rows:[row(1,'BV1ab2345678'),row(2,'BV1ab2345678')]}),invokeModel:async()=>{calls++;return JSON.stringify({considered_ids:[1,2],entries:[{name:'奶蛙',kind:'角色',meaning:'相同视频重复出现也不能认定跨视频佐证',observation_ids:[1,2]}]})},commit:async data=>{assert.deepEqual(data.entries,[]);return {ok:true}}})
  assert.equal((await engine.reflect()).ok,true)
  active=false
  assert.equal((await engine.reflect()).skipped,'disabled')
  assert.equal(calls,1)
})

test('通用 Day 和栏目标题不计入候选，旧证据仍保留且不进入模型',async()=>{
 const rows=[{id:1,bvid:'BV19SJi6VEj1',name:'Day 1',evidence_type:'标题',evidence:'【Day 1】...'},
  {id:2,bvid:'BV1ab2345678',name:'Day 1',evidence_type:'标题',evidence:'【Day 1】...'}]
 let calls=0
 const engine=createMemeLearning({getConfig:()=>({masterEnabled:true,memeMemoryEnabled:true}),read:async()=>({ok:true,rows,pending:2}),invokeModel:async()=>{calls++;return JSON.stringify({considered_ids:[1,2],entries:[{name:'奶蛙',kind:'角色',meaning:'相同视频重复出现也不能认定跨视频佐证',observation_ids:[1,2]}]})},commit:async data=>{assert.deepEqual(data.entries,[]);return {ok:true}}})
 const status=await engine.status();assert.deepEqual(status.pendingTitleHints,[])
 assert.equal(status.pending,0);assert.equal(rows.length,2)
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
  assert.deepEqual(await engine.reflect({force:true}),{ok:true,created:1,reviewed:3,revised:0,supplemented:0,supplementSources:0})
  assert.equal(modelCalls,1);assert.equal(call('list').pending,0)
  assert.deepEqual((await engine.status()).lastReview,{offered:3,considered:3,proposed:1,validated:1,reviewed:3,created:1,supplementSources:0})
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

test('insufficient evidence reports actual pending total instead of candidate page length',async()=>{
 const engine=createMemeLearning({getConfig:()=>({masterEnabled:true,memeMemoryEnabled:true}),read:async()=>({ok:true,rows:[],pending:220}),invokeModel:async()=>assert.fail('no model'),commit:async()=>assert.fail('no commit')})
 assert.deepEqual(await engine.reflect({force:true}),{ok:true,skipped:'insufficient-cross-video-evidence',pending:220})
})
test('approved full-size Chinese meme snapshot survives UTF-8 child stream and respects review',async()=>{
 const home=mkdtempSync(join(tmpdir(),'fish-meme-full-'))
 const python=process.env.PYTHON||'python',script=fileURLToPath(new URL('../lib/meme-memory-admin.py',import.meta.url))
 try{
  const setup=spawnSync(python,['-c',`import sqlite3,sys
c=sqlite3.connect(sys.argv[1])
c.execute('CREATE TABLE memes (id INTEGER PRIMARY KEY, name TEXT, aliases TEXT, meaning TEXT, kind TEXT, confidence TEXT, review_status TEXT, updated_at TEXT)')
c.executemany('INSERT INTO memes VALUES (?,?,?,?,?,?,?,?)',[(i,'unique-meme-'+str(i),'代'*140,'释'*219+'🐟','梗','有文字依据','approved',str(i).zfill(6)) for i in range(2000)])
c.execute('INSERT INTO memes VALUES (2001,?,?,?,?,?,?,?)',('pending-hidden','','未审核','梗','待核实','pending','999999'))
c.commit()`,join(home,'meme-memory.sqlite3')],{encoding:'utf8',timeout:10000})
  assert.equal(setup.status,0,setup.stderr)
  const readEntries=()=>readReplyMemeSnapshot({python,script,dataDir:home})
  const entries=await readEntries();assert.equal(entries.length,2000)
  assert.equal(entries.at(-1).name,'unique-meme-0');assert.equal(entries.at(-1).meaning,'释'.repeat(219)+'🐟')
  assert.ok(!entries.some(e=>e.name==='pending-hidden'))
  const lookup=createInteractionMemeLookup({dataDir:home,readEntries})
  assert.match((await lookup.forBatch([{text:'unique-meme-0'}]))[0],/unique-meme-0/)
 }finally{rmSync(home,{recursive:true,force:true})}
})
test('meme switch revoked during local snapshot read does not inject old knowledge',async()=>{
 const home=mkdtempSync(join(tmpdir(),'fish-meme-revoked-'))
 try{
  const {writeFileSync}=await import('node:fs');writeFileSync(join(home,'meme-memory.sqlite3'),'fixture')
  let enabled=true
  const lookup=createInteractionMemeLookup({dataDir:home,isEnabled:()=>enabled,readEntries:async()=>{enabled=false;return [{name:'测试梗',meaning:'释义',review_status:'approved'}]}})
  assert.deepEqual(await lookup.forBatch([{text:'测试梗'}]),[''])
 }finally{rmSync(home,{recursive:true,force:true})}
})


test('network culture keeps sources and refresh receipts without a separate switch',async()=>{
 const html=readFileSync(new URL('../lib/management-console.html',import.meta.url),'utf8')
 const js=readFileSync(new URL('../lib/management-console.js',import.meta.url),'utf8').replace(/\r\n/g,'\n')
 const panel=html.slice(html.indexOf('<section id="panel-meme"'),html.indexOf('<section id="panel-stickers"'))
 assert.match(panel,/鱼鱼的认知[\s\S]*?角色档案[\s\S]*?id="cognition-culture"[\s\S]*?id="meme-transition-note"/)
 assert.match(panel,/旧知识、来源和待核实标题仍保留/)
 assert.match(panel,/仅有标题线索时至少需要三个不同 BV；存在字幕、评论等正文证据时至少需要两个不同 BV/)
 assert.doesNotMatch(panel,/meme-auto-enabled|meme-auto-save|meme-learning-status|<h3>文化知识<\/h3>/)
 for(const id of ['culture-range','meme-new-save','meme-find','meme-learning-run','meme-learning-refresh'])assert.ok(panel.includes('id="'+id+'"'),id)
 const from=js.indexOf('  const loadMemeLearning='),to=js.indexOf('  const loadHome=',from)
 assert.ok(from>=0&&to>from)
 const elements=new Map()
 let fail=false,capacity=false,invalidations=0
 const $=id=>{if(!elements.has(id))elements.set(id,{textContent:'',addEventListener(_,cb){this.click=cb}});return elements.get(id)}
 const request=async path=>{assert.equal(path,'/meme-learning');if(fail)throw Error('offline');return {enabled:true,pending:3,lastRunAt:0,...(capacity?{capacity:{used:300,limit:300,remaining:0},lastReview:{offered:3,proposed:1,validated:1,reviewed:2,created:0}}:{})}}
 const {loadMemeLearning}=runInNewContext(js.slice(from,to)+'\n({loadMemeLearning})',{$,request,run:fn=>fn(),memeList:async()=>loadMemeLearning(),navigationScope:{invalidate(){invalidations++}}})
 await loadMemeLearning();assert.match($('meme-reflection-status').textContent,/3 条/)
 fail=true;await assert.rejects($('meme-learning-refresh').click(),/offline/);assert.match($('meme-reflection-status').textContent,/暂不可读取/);assert.doesNotMatch($('meme-reflection-status').textContent,/3 条/)
 fail=false;capacity=true;await $('meme-learning-refresh').click();assert.match($('meme-reflection-status').textContent,/3 条/)
 assert.match($('meme-reflection-status').textContent,/300\/300，剩余 0/)
 assert.match($('meme-reflection-status').textContent,/结算 2 条、新建 0 项/)
 assert.equal(invalidations,2)
})

test('整理先保证跨视频证据，热门词不挤掉后续候选；进度与实际提示一致',async()=>{
 const rows=Array.from({length:41},(_,i)=>({...row(i+1,'BV'+String(i).padStart(10,'0'),i<36?'重复标题':i<39?'爷青回':'新词'),evidence_type:'标题'}))
 rows[40].evidence_type='字幕'
 for(const x of rows.slice(0,36))x.existingKind='系列'
 let sent
 const engine=createMemeLearning({getConfig:()=>({masterEnabled:true,memeMemoryEnabled:true}),read:async()=>({ok:true,rows}),
   invokeModel:async prompt=>{sent=JSON.parse(prompt.split('\n').at(-1));return '{"entries":[]}'},commit:async()=>({ok:true})})
 const stats=await engine.status()
 assert.equal(stats.eligibleCount,3);assert.equal(stats.groupCount,3)
 assert.deepEqual(stats.pendingTitleHints.map(x=>x.needed),[3,3,2])
 await engine.reflect({force:true})
 assert.equal(sent.length,41)
 assert.equal(sent[0].name,'爷青回')
 assert.equal(sent.find(x=>x.name==='重复标题').existingKind,'系列')
 assert.equal(sent.filter(x=>x.name==='爷青回').length,3)
 assert.equal(sent.filter(x=>x.name==='新词').length,2)
})

test('discussion hints are literal, bounded and contain no original comment or user details',async()=>{
 const {cultureObservation}=await import('../lib/meme-learning.mjs')
 const bvid='BV1abcde1234',ctx={discussion:['这时候大家都说爷青回呀','@奶蛙 你好']}
 assert.deepEqual(cultureObservation({name:'爷青回',source:1},bvid,ctx),{videos:[{bvid,title:'爷青回',hint:'爷青回',discussionTerm:true}]})
 for(const hint of [{name:'新梗',source:1},{name:'爷青回',source:2},{name:'奶蛙',source:2},{source:1,name:'爷青回',bvid}]){
   assert.equal(cultureObservation(hint,bvid,ctx),undefined)
 }
})

test('跨视频提交按完整请求解析，超限拒绝，旧观察回执不能重复结算',t=>{
 const home=mkdtempSync(join(tmpdir(),'fish-commit-'))
 t.after(()=>rmSync(home,{recursive:true,force:true}))
 const script=fileURLToPath(new URL('../lib/meme-learning-admin.py',import.meta.url))
 const call=(mode,payload)=>{
   const r=spawnSync(process.env.PYTHON||'python',[script,home,mode],{input:JSON.stringify(payload),encoding:'utf8',timeout:10000})
   assert.equal(r.status,0,r.stderr);return JSON.parse(r.stdout)
 }
 const videos=Array.from({length:3},(_,i)=>({bvid:'BV123456789'+i,title:'【测试课题】原始标题'}))
 assert.equal(call('observe',{videos}).added,3)
 const observations=call('list',{}).rows
 const entries=[{name:'测试课题',kind:'系列',meaning:'多个视频都使用了同一个标题标记，含义待核实。',observation_ids:observations.map(r=>r.id)}]
 const send=n=>call('commit',{entries,observations,padding:'x'.repeat(n)})
 assert.equal(send(66000).ok,false);assert.equal(call('list',{}).pending,3)
 assert.equal(send(16500).reviewed,3);assert.equal(send(16500).reviewed,0)
})

test('capacity status reports stored occupancy separately from eligible evidence, without inventing old capacity',async()=>{
 const rows=[row(1,'BV1ab2345678'),row(2,'BV1cd2345678'),row(3,'BV1ef2345678','独立线索')]
 const config=()=>({masterEnabled:true,memeMemoryEnabled:true})
 let capacity={used:300,limit:300,remaining:0}
 const engine=createMemeLearning({getConfig:config,read:async()=>({ok:true,rows,...(capacity?{capacity}:{})}),
   invokeModel:async()=>assert.fail('read only'),commit:async()=>assert.fail('read only')})
 let status=await engine.status()
 assert.equal(status.pending,3);assert.equal(status.groupCount,2);assert.equal(status.eligibleCount,1)
 assert.equal(status.eligibleObservationCount,2);assert.deepEqual(status.capacity,capacity)
 capacity=null;status=await engine.status();assert.equal(status.capacity,undefined)
})

test('核验简介补证跨轮修订可回看，弱证据与手动编辑不可覆盖',async t=>{
 const home=mkdtempSync(join(tmpdir(),'meme-revise-'))
 t.after(()=>rmSync(home,{recursive:true,force:true}))
 const invoke=(script,args,input)=>JSON.parse(spawnSync(process.env.PYTHON||'python',
   [fileURLToPath(new URL('../lib/'+script,import.meta.url)),home,...args],{input:JSON.stringify(input||{}),encoding:'utf8',timeout:10000}).stdout)
 const call=(mode,payload)=>invoke('meme-learning-admin.py',[mode],payload)
 const owner=(mode,body)=>invoke('meme-memory-admin.py',[mode,JSON.stringify(body)])
 const read=()=>call('list'),rows=()=>read().rows
 const receipt=n=>({ok:true,bvid:'BV'+String(n).padStart(10,'0'),title:'【云鸟】创作手记'})
 const supplement=(n,desc)=>call('observe',verifiedDescriptionObservation(receipt(n),desc))
 assert.equal(verifiedDescriptionObservation({...receipt(1),ok:false},'云鸟'),null)
 assert.equal(verifiedDescriptionObservation(receipt(1),'云鸟 联系电话 13900000000'),null)
 call('observe',{videos:[1,2,3].map(receipt)})
 const original='标题反复提到云鸟，具体用途仍待进一步了解。'
 const entry={name:'云鸟',kind:'系列',meaning:original,observation_ids:rows().map(r=>r.id)}
 assert.equal(call('commit',{entries:[entry]}).created,1)
 assert.equal(supplement(1,'云鸟是之前的观察').added,0)
 call('observe',{videos:[4,5,6].map(receipt)})
 const proposal={...entry,revise:true,meaning:'这些资料把云鸟称作一组独立制作的短片。',observation_ids:rows().map(r=>r.id)}
 const submit=observations=>call('commit',{entries:[proposal],observations})
 assert.equal(submit(rows()).reviewed,0)
 assert.equal(supplement(4,'云鸟是一组独立短片').upgraded,1)
 assert.equal(submit(rows()).reviewed,0)
 assert.equal(supplement(5,'云鸟系列短片制作笔记').upgraded,1)
 const stale=rows();assert.equal(stale[0].priorMeaning,original)
 const engine=createMemeLearning({getConfig:()=>({masterEnabled:true,memeMemoryEnabled:true}),read,
   invokeModel:async prompt=>{assert.ok(prompt.includes(original));assert.ok(!prompt.includes(stale[0].priorVersion));return JSON.stringify({entries:[proposal]})},
   commit:payload=>call('commit',payload)})
 const res=await engine.reflect({force:true})
 assert.equal(res.revised,1);assert.equal(res.reviewed,3);assert.equal(res.created,0)
 const updated=owner('catalog',{}).entries[0]
 assert.equal(updated.meaning,proposal.meaning);assert.equal(updated.maintenance.previous,original)
 assert.equal(updated.confidence,'待核实')
 assert.equal(submit(stale).reviewed,0)
 for(const n of [7,8])assert.equal(supplement(n,'云鸟系列的后续说明'+n).added,1)
 const later=rows();assert.equal(later[0].priorMeaning,proposal.meaning)
 const follow={...proposal,observation_ids:later.map(r=>r.id),meaning:'第二轮核实后，补充独立制作的系列短片信息。'}
 const forged=later.map(r=>({...r,priorVersion:'stale'}))
 assert.equal(call('commit',{entries:[follow],observations:forged}).reviewed,0)
 assert.equal(call('commit',{entries:[follow],observations:later}).revised,1)
 assert.equal(owner('catalog',{}).entries[0].maintenance.previous,proposal.meaning)
 for(const n of [9,10])assert.equal(supplement(n,'云鸟短片系列制作幕后'+n).added,1)
 const pending=rows()
 const again={...proposal,observation_ids:pending.map(r=>r.id),meaning:'云鸟系列短片也包含了后续的作品。'}
 const manual='手工补充的版本应当有优先权。'
 assert.ok(owner('edit',{...updated,meaning:manual}).ok)
 assert.equal(call('commit',{entries:[again],observations:pending}).revised,0)
 assert.ok(!JSON.stringify(read()).includes(manual))
 assert.equal(owner('catalog',{}).entries[0].meaning,manual)
 assert.equal(read().pending,2)
})

test('complete culture groups rotate on review, failed commits do not consume their place',async()=>{
 const rows=Array.from({length:172},(_,i)=>row(i+1,'BV'+String(i).padStart(10,'0'),'公开候选'+Math.floor(i/2)))
 const sent=[]
 let fail=true
 const engine=createMemeLearning({getConfig:()=>({masterEnabled:true,memeMemoryEnabled:true}),read:()=>({ok:true,rows}),
   invokeModel:prompt=>{sent.push(JSON.parse(prompt.split('\n').at(-1)));return '{"entries":[]}'},
   commit:()=>({ok:!fail})})
 await engine.reflect({force:true})
 assert.equal((await engine.status()).lastAttempt.stage,'commit-failed')
 fail=false
 await engine.reflect({force:true})
 assert.deepEqual(sent[0],sent[1])
 const {lastAttempt}=await engine.status()
 assert.equal(lastAttempt.stage,'voluntary-pass')
 assert.ok(lastAttempt.waiting>0)
 for(let i=0;i<3;i++)await engine.reflect({force:true})
 assert.equal(new Set(sent.flat().map(r=>r.name)).size,86)
 assert.ok(sent.every(r=>r.length>35&&new Set(r.map(x=>x.name)).size*2===r.length))
 assert.doesNotMatch(JSON.stringify(lastAttempt),/公开候选|真实评论/)
 assert.equal(engine.start,undefined)
 await engine.closeAndWait()
})

test('a switch revoked during the culture snapshot blocks model disclosure',async()=>{
 let enabled=true
 const engine=createMemeLearning({getConfig:()=>({masterEnabled:true,memeMemoryEnabled:enabled}),
   read:()=>{enabled=false;return {ok:true,rows:[row(1,'BV0000000001'),row(2,'BV0000000002')]}},
   invokeModel:()=>assert.fail('no dispatch'),commit:()=>assert.fail('no commit')})
 assert.equal((await engine.reflect()).skipped,'disabled')
 assert.equal((await engine.status()).lastAttempt.stage,'disabled')
})

test('历史时钟不再阻塞，跨实例互斥只持续到当前反思结束',async t=>{
 const {withDurableFileLockAsync}=await import('../lib/durable-file-lock.mjs')
 const home=mkdtempSync(join(tmpdir(),'reflection-clock-'))
 t.after(()=>rmSync(home,{recursive:true,force:true}))
 const script=fileURLToPath(new URL('../lib/meme-learning-admin.py',import.meta.url))
 const call=(mode,payload)=>{const r=spawnSync(process.env.PYTHON||'python',[script,home,mode],{input:JSON.stringify(payload||{}),encoding:'utf8',timeout:10000});assert.equal(r.status,0,r.stderr);return JSON.parse(r.stdout)}
 call('observe',{videos:[]})
 const rows=[row(1,'BV1ab2345678'),row(2,'BV1cd2345678')]
 let models=0,allowed=true
 const file=join(home,'meme-memory.sqlite3')
 const old=spawnSync(process.env.PYTHON||'python',['-c',"import sqlite3,sys;c=sqlite3.connect(sys.argv[1]);c.execute('create table meme_reflection_clock(id integer,due_ms integer)');c.execute('insert into meme_reflection_clock values (1,9999999999999)');c.commit()",file])
 assert.equal(old.status,0)
 const build=()=>createMemeLearning({getConfig:()=>({masterEnabled:allowed,memeMemoryEnabled:true}),
   read:()=>({...call('list'),rows}),withLock:fn=>withDurableFileLockAsync(file+'.reflect.lock',fn),
   invokeModel:()=>{models++;return '{"entries":[]}'},commit:()=>({ok:true})})
 const first=build()
 assert.equal((await first.status()).nextCheckAt,undefined)
 assert.equal((await first.status()).dueAt,undefined)
 assert.equal(models,0)
 const results=await Promise.all([first.reflect(),build().reflect()])
 assert.equal(models,1)
 assert.equal(results.filter(r=>r.skipped==='busy').length,1)
 await first.closeAndWait()
 assert.equal((await build().reflect()).ok,true)
 allowed=false
 assert.equal((await build().reflect({force:true})).skipped,'disabled')
 assert.equal(models,2)
})
test('取得互斥锁后撤销授权、存储失败或没有观察均不调用模型',async()=>{
 for(const mode of ['disabled','error','empty']){
   let enabled=true,models=0
   const engine=createMemeLearning({getConfig:()=>({masterEnabled:enabled,memeMemoryEnabled:true}),
     read:()=>{if(mode==='error'&&enabled){enabled=false;throw Error('SECRET')}return {ok:true,rows:mode==='empty'?[]:[row(1,'BV1ab2345678')]}},
     withLock:fn=>{if(mode==='disabled')enabled=false;return fn()},
     invokeModel:()=>{models++},commit:()=>assert.fail()})
   await engine.reflect()
   assert.equal(models,0)
   assert.doesNotMatch(JSON.stringify((await engine.status()).lastAttempt),/SECRET/)
 }
})
