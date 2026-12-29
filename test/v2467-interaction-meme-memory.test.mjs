import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {readFileSync} from 'node:fs';
import {spawn,spawnSync} from 'node:child_process';
import {runInNewContext} from 'node:vm';
import {fileURLToPath} from 'node:url';
import {createInteractionBatcher} from '../lib/interaction-batch.mjs';
import {createSocialContextAssembler} from '../lib/social-context-assembler.mjs';
import {buildReplyMemeContext,findReplyMemeMatches,createInteractionMemeLookup,readReplyMemeSnapshot} from '../lib/interaction-meme-memory.mjs';

// Capture test-only log messages rather than mixing raw UTF-8 stdout with
// Node 22 test-runner IPC (nodejs/node#64061, #65934). Production logging is unchanged.
function captureMemeLogger(){
  const info=[],warnings=[];
  return {info,warnings,logger:{info:message=>info.push(message),warn:message=>warnings.push(message)}};
}

const memes=[
  {name:'鱼来',aliases:'牛来、🐟鱼来,召唤大肥鱼',kind:'梗',meaning:'在大肥鱼评论区反复喊鱼来，通常是召唤大肥鱼接梗。',confidence:'有文字依据',review_status:'approved'},
  {name:'饭桶鱼',aliases:'',kind:'梗',meaning:'只是测试不应串到其他用户。',confidence:'有文字依据',review_status:'approved'},
  {name:'没审核的梗',aliases:'',meaning:'未经审核',review_status:'pending'},
  {name:'被拒绝的梗',aliases:'',meaning:'已拒绝',review_status:'rejected'},
  {name:'模糊的梗',aliases:'',meaning:'尚不确定的来源',confidence:'待核实',review_status:'approved'},
];
test('回复时准确检索梗名称及别名、无匹配不注入',()=>{
  assert.match(buildReplyMemeContext({text:'🐟鱼来！🐟鱼来！'},memes),/召唤大肥鱼接梗/);
  assert.match(buildReplyMemeContext({text:'牛来！'},memes),/鱼来/);
  assert.equal(buildReplyMemeContext({text:'今天天气真好'},memes),'');
  assert.equal(buildReplyMemeContext({text:'没审核的梗 和 被拒绝的梗'},memes),'');
  const raw=buildReplyMemeContext({text:'模糊的梗'},memes);
  assert.match(raw,/待核实/);
  assert.match(raw,/不得当作事实/);
});
test('不让无关视频热评触发梗，允许当前楼层直接上文触发',()=>{
  assert.equal(buildReplyMemeContext({text:'你好',context:'本视频热门评论：鱼来，给我饭桶鱼'},memes),'');
  assert.match(buildReplyMemeContext({text:'它是什么？',memeSourceText:'上一层说鱼来鱼来'},memes),/鱼来/);
  assert.match(buildReplyMemeContext({kind:'dm',text:'这是怎么回事',history:[{role:'user',text:'大家都说鱼来'},{role:'assistant',text:'还没查过'}]},memes),/鱼来/);
  assert.equal(findReplyMemeMatches({text:'你好',history:[{role:'assistant',text:'鱼来'}]},memes).length,0);
});
test('现行独立社交轮次：评论完整模式与私信按需读取梗，不跨 UID 或渠道共享',async()=>{
  // The legacy preloaded-batch expectation is invalid: DM always starts in
  // compact mode and can request only its own meme evidence on a later turn.
  const received=[],lookups=[];
  const assembler=createSocialContextAssembler({
    policy:{actor:()=>({role:'friend'}),memoryScope:()=> 'public-social',
      canViewIdentity:()=>false,canViewRelationship:()=>false},
    memoryRetriever:{socialContext:()=>''},
    getMeme:async item=>{lookups.push({uid:item.uid,kind:item.kind});return buildReplyMemeContext(item,memes)},
    logger:{warn(){}}
  });
  const batcher=createInteractionBatcher({delayMs:1,batchSize:3,
    getContextMode:()=> 'full',getPersona:()=>'',logger:{warn(){},info(){}},
    prepareContexts:(rows,options)=>assembler.batch(rows,options),
    loadRequestedContexts:(rows,requested)=>assembler.batch(rows,{mode:'compact',requestedByIndex:requested}),
    invoke:async prompt=>{
      const items=JSON.parse(prompt.split('消息：').at(-1));
      assert.equal(items.length,1,'不同 UID 或私信/评论不能共用模型输入');
      const item=items[0];received.push(item);
      let result={id:'0',action:'skip',reply:'',todoDisposition:'none',mood:'neutral',intensity:0};
      if(item.uid==='100')result={...result,action:'reply',reply:'来啦'};
      if(item.uid==='200')result=item.memeContext
        ?{...result,action:'reply',reply:'你好'}
        :{...result,contextRequests:['meme']};
      return JSON.stringify({items:[result]});
    }});
  try{
    const output=await Promise.all([
      batcher.generate({kind:'comment',uid:'100',text:'鱼来鱼来'}),
      batcher.generate({kind:'dm',uid:'200',text:'饭桶鱼来了'}),
      batcher.generate({kind:'dm',uid:'300',text:'下午好'})
    ]);
    assert.deepEqual(output,['来啦','你好','SKIP']);
    assert.equal(received.length,4,'只需为明确请求梗知识的私信增加一次模型调用');
    const comment=received.filter(x=>x.uid==='100');
    const memeDm=received.filter(x=>x.uid==='200');
    const plainDm=received.filter(x=>x.uid==='300');
    assert.equal(comment.length,1);assert.equal(memeDm.length,2);assert.equal(plainDm.length,1);
    assert.match(comment[0].memeContext,/鱼来/);
    assert.doesNotMatch(comment[0].memeContext,/饭桶鱼/);
    assert.equal(memeDm[0].memeContext,'','私信首轮不预先读取梗库');
    assert.match(memeDm[1].memeContext,/饭桶鱼/);
    assert.doesNotMatch(memeDm[1].memeContext,/鱼来/);
    assert.equal(plainDm[0].memeContext,'','无需求时不检索、不注入梗知识');
    assert.deepEqual(lookups,[{uid:'100',kind:'comment'},{uid:'200',kind:'dm'}]);
  }finally{batcher.stop()}
});
test('缓存根据梗库文件修改更新、总开关关闭时不检索',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'fish-meme-'));
  try{
    const file=join(dir,'meme-memory.sqlite3');await writeFile(file,'data');
    let enabled=true,loads=0,entries=[memes[0]];
    const logs=captureMemeLogger();
    const lookup=createInteractionMemeLookup({dataDir:dir,isEnabled:()=>enabled,readEntries:async()=>{loads++;return entries},logger:logs.logger,ttlMs:20000});
    assert.match((await lookup.forBatch([{text:'鱼来'}]))[0],/鱼来/);
    assert.match((await lookup.forBatch([{text:'鱼来'}]))[0],/鱼来/);
    assert.equal(loads,1,'数据库没有改动不应反复调用 Python');
    entries=[memes[1]];await writeFile(file,'data-updated-larger');
    assert.equal((await lookup.forBatch([{text:'鱼来'}]))[0],'');
    assert.match((await lookup.forBatch([{text:'饭桶鱼'}]))[0],/饭桶鱼/);
    assert.equal(loads,2,'SQLite 文件变化应更新缓存');
    enabled=false;
    assert.deepEqual(await lookup.forBatch([{text:'饭桶鱼'}]),['']);
    assert.equal(loads,2);
    assert.deepEqual(logs.info,['批量消息1（评论）命中：鱼来','批量消息1（评论）命中：鱼来','批量消息1（评论）命中：饭桶鱼']);
    assert.deepEqual(logs.warnings,[]);
  }finally{await rm(dir,{recursive:true,force:true})}
});
test('读取失败不影响互动 AI 继续生成；没有数据库也不会启动检索',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'fish-meme-none-'));
  try{
    let loads=0;
    const logs=captureMemeLogger();
    const lookup=createInteractionMemeLookup({dataDir:dir,readEntries:async()=>{loads++;throw Error('broken')},logger:logs.logger});
    assert.deepEqual(await lookup.forBatch([{text:'鱼来'}]),['']);
    assert.equal(loads,0);
    await writeFile(join(dir,'meme-memory.sqlite3'),'data');
    assert.deepEqual(await lookup.forBatch([{text:'鱼来'}]),['']);
    assert.equal(loads,1);
    assert.deepEqual(logs.info,[]);assert.deepEqual(logs.warnings,['读取互动梗知识失败（不影响回复）：broken']);
  }finally{await rm(dir,{recursive:true,force:true})}
});
test('评论自动与人工回复都携带原始父评论，配置与入口均连接',()=>{
  const comment=readFileSync(new URL('../lib/comment-interact.mjs',import.meta.url),'utf8');
  const index=readFileSync(new URL('../index.js',import.meta.url),'utf8');
  assert.equal((comment.match(/memeSourceText:x\.context/g)||[]).length,2,'两个实际评论生成分支都必须传入父评论材料');
  assert.match(index,/getMeme:async\(item\)=>\(await interactionMemeLookup\.forBatch\(\[item\]\)\)/);
  assert.match(index,/prepareContexts:\(batch,\{mode\}=\{\}\)=>socialContextAssembler\?\.batch\(batch,\{mode\}\)/);
  assert.match(index,/cfg\.memeMemoryEnabled===true/);
});

test('owner moderation invalidates in-flight meme snapshot and concurrent lookup until the write closes',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'fish-meme-moderation-'));
 try{
  await writeFile(join(dir,'meme-memory.sqlite3'),'fixture');let reads=0,releaseRead,started;
  const began=new Promise(r=>started=r);
  const logs=captureMemeLogger();
  const lookup=createInteractionMemeLookup({dataDir:dir,logger:logs.logger,readEntries:async()=>{reads++;if(reads===1){started();return new Promise(r=>releaseRead=r)}return [memes[1]]}});
  const old=lookup.forBatch([{text:'鱼来'}]);await began;
  const finishA=lookup.beginMutation(),finishB=lookup.beginMutation();
  assert.deepEqual(await lookup.forBatch([{text:'鱼来'}]),['']);
  finishA();finishA();assert.deepEqual(await lookup.forBatch([{text:'鱼来'}]),['']);
  finishB();releaseRead([memes[0]]);assert.deepEqual(await old,['']);
  assert.match((await lookup.forBatch([{text:'饭桶鱼'}]))[0],/饭桶鱼/);assert.equal(reads,2);
  assert.deepEqual(logs.info,['批量消息1（评论）命中：饭桶鱼']);assert.deepEqual(logs.warnings,[]);
 }finally{await rm(dir,{recursive:true,force:true})}
});

// Execute the real management branch and the real Python SQLite admin script.
test('real owner moderation route cannot return a previously approved snapshot after deleting its entry',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'fish-meme-route-'));
 const pluginDir=fileURLToPath(new URL('../',import.meta.url)),python=process.env.PYTHON||'python',script=join(pluginDir,'lib','meme-memory-admin.py');
 try{
  const call=(mode,data)=>{const r=spawnSync(python,[script,dir,mode,data],{encoding:'utf8',timeout:10000});assert.equal(r.status,0,r.stderr);return JSON.parse(r.stdout)};
  const add=call('add',JSON.stringify({name:'鱼来',aliases:'',meaning:'真实公开的测试释义，仅用于本地回归。',kind:'梗',confidence:'有文字依据'}));assert.equal(add.ok,true,JSON.stringify(add));
  const rows=call('list','鱼来').entries;assert.equal(rows.length,1);
  let release,started;const began=new Promise(r=>started=r);let reads=0;
  const logs=captureMemeLogger();
  const lookup=createInteractionMemeLookup({dataDir:dir,logger:logs.logger,readEntries:async()=>{const snapshot=await readReplyMemeSnapshot({python,script,dataDir:dir});if(++reads===1){started();await new Promise(r=>release=r)}return snapshot}});
  const host=readFileSync(new URL('../index.js',import.meta.url),'utf8'),a=host.indexOf("    if ((req.method === 'GET' && path === '/api/bili-duty/meme-memory')"),b=host.indexOf("    if (req.method === 'GET' && path === '/api/bili-duty/video-discussion-diagnostics')",a);assert.ok(a>=0&&b>a);
  const route=runInNewContext('(async(req,res,path)=>{'+host.slice(a,b)+'})',{interactionMemeLookup:lookup,pluginDir,stateDir:dir,cfg:{pythonPath:python},storagePyEnv:()=>process.env,join,spawn,Buffer,readBody:async()=>({id:rows[0].id}),setTimeout,clearTimeout,sendJson:(_res,status,body)=>({status,body})});
  const pending=lookup.forBatch([{text:'鱼来'}]);await began;
  const result=await route({method:'POST'},{},'/api/bili-duty/meme-memory/delete');assert.equal(result.status,200,JSON.stringify(result));assert.equal(result.body.deleted,true);
  release();assert.deepEqual(await pending,['']);assert.deepEqual(await lookup.forBatch([{text:'鱼来'}]),['']);assert.equal(call('list','鱼来').entries.length,0);
  const role=call('add',JSON.stringify({name:'蓝帽小鱼',meaning:'虚构角色',kind:'角色',confidence:'有文字依据'}))
  assert.ok(role.ok)
  const leads=await lookup.portraitLeads(()=>true)
  assert.deepEqual(leads.names,['蓝帽小鱼'])
  rows[0].id=role.id
  const removed=await route({method:'POST'},{},'/api/bili-duty/meme-memory/delete')
  assert.equal(removed.body.deleted,true)
  assert.equal(leads.valid(),false)
  assert.deepEqual((await lookup.portraitLeads(()=>true)).names,[])
  assert.deepEqual(logs.info,[]);assert.deepEqual(logs.warnings,[]);
 }finally{await rm(dir,{recursive:true,force:true})}
});

test('private cognition reuses approved culture snapshot, no logging owner query, revokes delivered results',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'fish-cognition-'))
 try{
  await writeFile(join(dir,'meme-memory.sqlite3'),'data')
  let enabled=true,current=true,logs=0,reads=0
  const lookup=createInteractionMemeLookup({dataDir:dir,isEnabled:()=>enabled,readEntries:async()=>{reads++;return [...memes,{name:'未审私话',meaning:'不可交付',review_status:'pending'}]},logger:{info(){logs++},warn(){}}})
  const rows=await lookup.recallCognition('鱼来',()=>current)
  assert.equal(rows.length,1);assert.match(rows[0].summary,/公开文化认识.*鱼来/);assert.equal(rows.validateRecall(),true)
  assert.deepEqual(await lookup.recallCognition('未审私话',()=>current),[])
  assert.equal(logs,0);assert.equal(reads,1)
  const done=lookup.beginMutation();assert.equal(rows.validateRecall(),false);assert.deepEqual(await lookup.recallCognition('鱼来',()=>current),[]);done()
  const fresh=await lookup.recallCognition('鱼来',()=>current);assert.equal(fresh.validateRecall(),true)
  current=false;assert.equal(fresh.validateRecall(),false);assert.deepEqual(await lookup.recallCognition('鱼来',()=>current),[])
  current=true;enabled=false;assert.equal(fresh.validateRecall(),false)
 }finally{await rm(dir,{recursive:true,force:true})}
})

test('portrait leads expose only approved role names, moderation invalidates the pending selection',async t=>{
 const dataDir=await mkdtemp(join(tmpdir(),'portrait-'))
 t.after(()=>rm(dataDir,{recursive:true,force:true}))
 await writeFile(join(dataDir,'meme-memory.sqlite3'),'fixture')
 const lookup=createInteractionMemeLookup({dataDir,readEntries:async()=>[
  {kind:'角色',name:'海蓝',meaning:'不能进入菜单',review_status:'approved'},
  {kind:'角色',name:'待复核',review_status:'pending'},
  {kind:'系列',name:'同名作品',review_status:'approved'}]})
 const offered=await lookup.portraitLeads(()=>true)
 assert.deepEqual(offered.names,['海蓝'])
 const done=lookup.beginMutation()
 assert.equal(offered.valid(),false)
 assert.equal(await lookup.portraitLeads(()=>true),null)
 done()
 assert.equal(offered.valid(),false)
 assert.equal(await lookup.portraitLeads(()=>false),null)
})
