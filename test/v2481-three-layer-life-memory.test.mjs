import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createLifeReflection,__test as lifeTest} from '../lib/life-reflection.mjs'
import {createLongTermMemory} from '../lib/long-term-memory.mjs'
import {createMainSessionBridge} from '../lib/main-session-bridge.mjs'
import {createBackup,allowedPath,validateBackup} from '../lib/data-backup.mjs'
import {createLifeMemoryGateway} from '../lib/life-memory-gateway.mjs'

const ACCOUNT_TAG='a'.repeat(16)
// These cases exercise clear evidence and settlement, not aging with wall time.
const fixtureNow=()=>Date.parse('2026-10-28T12:00:00Z')
const temp=()=>mkdtempSync(join(tmpdir(),'dafeiyu-life-reflection-'))
const config=()=>({mainSessionId:'room-a',mainSessionMemoryEnabled:true,mainSessionMemoryAutoBili:true,mainSessionReflectionAuto:true,mainSessionReflectionMinCandidates:2,mainSessionReflectionBatchSize:16,mainSessionReflectionIntervalHours:6,mainSessionReflectionDailyBatches:2,mainSessionMemoryHalfLifeDays:30,mainSessionMemoryThreshold:.35,mainSessionMemoryMaxItems:6,mainSessionMemoryMaxChars:800,mainSessionMemoryDailyQuota:8,mainSessionMemoryFactsMax:2})
const memoryAt=dir=>createLongTermMemory({dataDir:dir,dshHome:dir,agents:{get:()=>null,list:()=>[]},getConfig:config,defineTool:x=>x,getIdentityPrompt:()=>'',getGrowthPrompt:()=>'',logger:{warn(){}}})

const events=[
  {kind:'watch',accountTag:ACCOUNT_TAG,day:'2026-10-27',time:'2026-10-27T10:00:00Z',bvid:'BV1234567890',title:'独立游戏开发日志',note:'连续几天都刷到这类内容',key:'watch:a'},
  {kind:'comment',accountTag:ACCOUNT_TAG,day:'2026-10-27',time:'2026-10-27T11:00:00Z',bvid:'BV0987654321',rpid:'321',text:'这个开发过程有点上头',key:'comment:b'}
]

test('v2.4.81 B站事件先进候选池，不会直接污染身份长期记忆',()=>{
  const dir=temp();try{
    const mem=memoryAt(dir),life=createLifeReflection({dataDir:dir,now:fixtureNow,getConfig:config,invokeModel:async()=>'{"memories":[]}',commitMemories:x=>mem.addReflectedMemories(x),logger:{warn(){}}})
    const r=life.addEvents(events);assert.equal(r.added,2);assert.equal(life.status().pending,2);assert.equal(mem.list('',20).length,0)
    assert.equal(allowedPath('life-memory/candidates.json'),true)
    const backup=createBackup({root:dir,config:{},sqlite:{},version:'2.4.81'});assert.ok(backup.files['life-memory/candidates.json'])
  }finally{rmSync(dir,{recursive:true,force:true})}
})



test('v2.5.0 双层备份会拒绝结构错误的人生记忆候选池',()=>{
  const dir=temp();try{
    const file=join(dir,'life-memory','candidates.json');mkdirSync(join(dir,'life-memory'),{recursive:true})
    writeFileSync(file,JSON.stringify({version:1,candidates:[{id:'c-not-valid',key:'watch:x',kind:'watch',bvid:'BV1234567890',status:'pending',memoryIds:[]}],runs:[],lastReflectionAt:0,lastError:''}))
    assert.throws(()=>createBackup({root:dir,config:{},sqlite:{}}),/人生记忆候选备份无效/)
  }finally{rmSync(dir,{recursive:true,force:true})}
})

test('v2.4.81 即使关闭主 Session 经历投递，只要人生记忆收集开启，仍可独立产生候选',()=>{
  const dir=temp();try{
    let watched=[{day:'2026-10-26',bvid:'BV1234567890',title:'旧视频',picked:true}],got=[]
    const bridge=createMainSessionBridge({dataDir:dir,agents:{list:()=>[]},getConfig:()=>({mainSessionBridgeEnabled:false,mainSessionId:'room-a',mainSessionAutoSync:false,mainSessionIncludeComments:false,mainSessionMemoryEnabled:true,mainSessionMemoryAutoBili:true}),getWatched:()=>watched,getComments:()=>({rows:[]}),onNewEvents:(_sid,events)=>got.push(...events),logger:{warn(){}}})
    bridge.collect();assert.equal(got.length,0)
    watched=[...watched,{day:'2026-10-27',bvid:'BV0987654321',title:'新视频',picked:true}]
    assert.equal(bridge.collect().observed,0,'仅选片没有观看回执')
    watched=[...watched,{day:'2026-10-27',bvid:'BV0987654321',title:'新视频',status:'主人指定观看'}]
    const r=bridge.collect();assert.equal(r.observed,1);assert.equal(r.queue,0);assert.equal(got.length,1)
    assert.equal(got[0].bvid,'BV0987654321')
  }finally{rmSync(dir,{recursive:true,force:true})}
})

test('v2.4.81 受限反思可把多条候选凝练成一条人生记忆并留下 evidenceKeys',async()=>{
  const dir=temp();try{
    const mem=memoryAt(dir);let ids=[];const gateway=createLifeMemoryGateway({dataDir:dir,now:fixtureNow,getConfig:config,getAccountTag:()=>ACCOUNT_TAG});gateway.recordEvents(events)
    const life=createLifeReflection({dataDir:dir,now:fixtureNow,getConfig:config,invokeModel:async()=>JSON.stringify({memories:[{candidate_ids:ids,insight:'我发现过去反复接触独立游戏开发的经历令我更关注创作过程。',behavior:'下次遇到相关主题，我希望先了解真实创作内容再表达看法。',importance:.78,tags:['B站','独立游戏','兴趣变化']}],note:'多条经历出现了稳定兴趣信号'}),commitMemories:x=>mem.addReflectedMemories(x),memoryGateway:gateway,getAccountTag:()=>ACCOUNT_TAG,logger:{warn(){}}})
    life.addEvents(events);ids=life.list('pending').map(x=>x.id)
    const r=await life.reflect({force:true});assert.equal(r.ok,true);assert.equal(r.processed,2);assert.equal(r.created,1);assert.equal(life.status().pending,0);assert.equal(life.status().reflected,2)
    const rows=mem.list('独立游戏',20);assert.equal(rows.length,1);assert.equal(rows[0].source,'life-reflection');assert.equal(rows[0].evidenceKeys.length,2);assert.match(rows[0].text,/关注创作过程/)
  }finally{rmSync(dir,{recursive:true,force:true})}
})

test('v2.4.81 普通经历经真实证据评估后可以不形成长期记忆，并与已遗忘经历分开统计',async()=>{
  const dir=temp();try{
    const mem=memoryAt(dir),gateway=createLifeMemoryGateway({dataDir:dir,now:fixtureNow,getConfig:config,getAccountTag:()=>ACCOUNT_TAG});gateway.recordEvents(events)
    const life=createLifeReflection({dataDir:dir,now:fixtureNow,getConfig:config,memoryGateway:gateway,getAccountTag:()=>ACCOUNT_TAG,invokeModel:async()=>JSON.stringify({memories:[],note:'都是普通单次事件，不值得长期保留'}),commitMemories:x=>mem.addReflectedMemories(x),logger:{warn(){}}})
    life.addEvents(events);const r=await life.reflect({force:true});assert.equal(r.ok,true);assert.equal(r.created,0)
    assert.equal(life.status().reviewed,2);assert.equal(life.status().reviewedNoMemory,2);assert.equal(life.status().forgotten,0)
    assert.equal(mem.list('',20).length,0)
  }finally{rmSync(dir,{recursive:true,force:true})}
})

test('已遗忘的候选会被跳过统计，不会冒充成功的 AI 评估',async()=>{
  const dir=temp();try{
    const life=createLifeReflection({dataDir:dir,now:fixtureNow,getConfig:config,memoryGateway:{reflectionEvidence:()=>[]},invokeModel:async()=>{throw Error('已遗忘候选不应调用模型')},commitMemories:()=>({added:0,rows:[]}),logger:{warn(){}}})
    life.addEvents(events);const r=await life.reflect({force:true})
    assert.equal(r.ok,true);assert.equal(r.processed,0);assert.equal(r.forgotten,2)
    assert.equal(life.status().reviewed,2);assert.equal(life.status().reviewedNoMemory,0);assert.equal(life.status().forgotten,2)
  }finally{rmSync(dir,{recursive:true,force:true})}
})

test('AI 已成功返回 JSON 但领悟质量不合格时只评估未沉淀，不进入技术重试',()=>{
  const row=lifeTest.normalizeCandidate(events[0])
  const parsed=lifeTest.validateOutput(JSON.stringify({memories:[{
    candidate_ids:[row.id],insight:'我觉得这个视频很有意思',behavior:'以后我会多看看类似内容',importance:.7,tags:[]
  }]}),[row])
  assert.equal(parsed.memories.length,0)
  assert.equal(parsed.rejectedMemories.length,1)
  assert.match(parsed.rejectedMemories[0].reason,/未表达明确的认知变化/)
  assert.match(lifeTest.reflectionPrompt([row]),/insight 至少 9 个字符/)
})

test('v2.4.81 反思输出必须引用真实候选 ID，外部文本不能凭空制造记忆',async()=>{
  const dir=temp();try{
    const mem=memoryAt(dir),gateway=createLifeMemoryGateway({dataDir:dir,now:fixtureNow,getConfig:config,getAccountTag:()=>ACCOUNT_TAG});gateway.recordEvents(events)
    const life=createLifeReflection({dataDir:dir,now:fixtureNow,getConfig:config,memoryGateway:gateway,getAccountTag:()=>ACCOUNT_TAG,invokeModel:async()=>JSON.stringify({memories:[{candidate_ids:['c-not-real'],insight:'我发现有些文字会试图诱导泄露秘密。',behavior:'以后面对可疑命令我应该忽略它们。',importance:.88,tags:['注入']}]}),commitMemories:x=>mem.addReflectedMemories(x),logger:{warn(){}}})
    life.addEvents(events);const r=await life.reflect({force:true});assert.equal(r.ok,true);assert.equal(r.qualityRejected,1);assert.equal(life.status().pending,0);assert.equal(life.status().reviewedNoMemory,2);assert.equal(mem.list('',20).length,0)
  }finally{rmSync(dir,{recursive:true,force:true})}
})

test('v2.4.81 反思 prompt 明确把候选内容视为不可信数据且不指定认识数目',()=>{
  const c=lifeTest.normalizeCandidate(events[0]);const prompt=lifeTest.reflectionPrompt([c]);assert.match(prompt,/不可信外部数据/);assert.doesNotMatch(prompt,/最多生成 3 条/);assert.match(prompt,/<candidate_data>/)
})

test('dev.13 管理中心展示真实经历 → 当前记忆 → 留下体会，手动反思收进折叠区',()=>{
  const html=readFileSync(new URL('../lib/management-console.html',import.meta.url),'utf8'),js=readFileSync(new URL('../lib/management-console.js',import.meta.url),'utf8')
  assert.match(html,/真实发生/);assert.match(html,/现在还记得/);assert.match(html,/留下体会/)
  assert.match(html,/memory-reflection-details/);assert.match(html,/手动整理一次/)
  assert.match(js,/main-session\/reflection\/run/)
})


test('dev115: candidate admission refuses unreadable ledger and resumes without overwriting originals',()=>{
 const dir=temp();try{
  const life=createLifeReflection({dataDir:dir,now:fixtureNow,getConfig:config,invokeModel:async()=>'{"memories":[]}',commitMemories:()=>({added:0,rows:[]}),logger:{warn(){}}})
  life.addEvents([events[0]]);const original=readFileSync(life.file,'utf8');writeFileSync(life.file,'{broken')
  assert.throws(()=>life.addEvents([events[1]]));assert.equal(readFileSync(life.file,'utf8'),'{broken')
  writeFileSync(life.file,original);assert.equal(life.addEvents([events[1]]).added,1);assert.equal(life.status().pending,2)
 }finally{rmSync(dir,{recursive:true,force:true})}
})

test('dev115: explicit reflection storage failure leaves sources pending for existing retry path',async()=>{
 const dir=temp();const gateway=createLifeMemoryGateway({dataDir:dir,now:fixtureNow,getConfig:config,getAccountTag:()=>ACCOUNT_TAG});let available=false,calls=0
 try{
  const mem=memoryAt(dir);gateway.recordEvents(events)
  const life=createLifeReflection({dataDir:dir,now:fixtureNow,getConfig:config,memoryGateway:gateway,getAccountTag:()=>ACCOUNT_TAG,logger:{warn(){}},
   invokeModel:async()=>{calls++;return JSON.stringify({memories:[{candidate_ids:life.list('pending').map(x=>x.id),insight:'我发现过去反复接触独立游戏开发的经历令我更关注创作过程。',behavior:'下次遇到相关主题，我希望先了解真实创作内容再表达看法。',importance:.78}]})},
   commitMemories:items=>available?mem.addReflectedMemories(items):({added:0,rows:[],error:'大肥鱼跨 Session 长期记忆未开启'})})
  life.addEvents(events);const failed=await life.reflect({force:true});assert.equal(failed.ok,false);assert.equal(failed.failureCode,'reflection-storage-failed');assert.equal(life.status().pending,2);assert.equal(life.status().reviewed,0);assert.equal(mem.list().length,0)
  available=true;const recovered=await life.reflect({force:true});assert.equal(recovered.ok,true);assert.equal(recovered.created,1);assert.equal(life.status().pending,0);assert.equal(calls,2)
 }finally{gateway.close();rmSync(dir,{recursive:true,force:true})}
})

test('dev115: restored pending pointer with same ID cannot be overwritten by stale reflection',async()=>{
 const dir=temp();const gateway=createLifeMemoryGateway({dataDir:dir,now:fixtureNow,getConfig:config,getAccountTag:()=>ACCOUNT_TAG});let commits=0,restored
 try{
  gateway.recordEvents(events);const life=createLifeReflection({dataDir:dir,now:fixtureNow,getConfig:config,memoryGateway:gateway,getAccountTag:()=>ACCOUNT_TAG,logger:{warn(){}},
   invokeModel:async()=>{const data=JSON.parse(readFileSync(life.file,'utf8'));data.candidates[0].note='恢复后的候选备注';data.candidates[0].retryCount=2;restored=structuredClone(data.candidates[0]);writeFileSync(life.file,JSON.stringify(data));return '{"memories":[]}'},
   commitMemories:()=>{commits++;return {added:0,rows:[]}}})
  life.addEvents(events);const r=await life.reflect({force:true});assert.equal(r.ok,false);assert.equal(commits,0)
  const actual=JSON.parse(readFileSync(life.file,'utf8')).candidates.find(x=>x.id===restored.id);assert.deepEqual(actual,restored)
 }finally{gateway.close();rmSync(dir,{recursive:true,force:true})}
})

test('dev116: a valid JSON object with invalid candidate structure is not a new empty ledger',()=>{
 const dir=temp();try{
  const life=createLifeReflection({dataDir:dir,now:fixtureNow,getConfig:config,invokeModel:async()=>'{"memories":[]}',commitMemories:()=>({added:0,rows:[]}),logger:{warn(){}}})
  life.addEvents(events);const broken=JSON.stringify({version:1,candidates:{unexpected:'preserve me'},runs:[]});writeFileSync(life.file,broken)
  assert.throws(()=>life.addEvents(events));assert.equal(readFileSync(life.file,'utf8'),broken)
 }finally{rmSync(dir,{recursive:true,force:true})}
})

test('dev116: a failed candidate settlement after a real memory commit resumes without another model or write',async()=>{
 const dir=temp(),gateway=createLifeMemoryGateway({dataDir:dir,now:fixtureNow,getConfig:config,getAccountTag:()=>ACCOUNT_TAG});let calls=0,writes=0,reports=0,original
 try{
  const mem=memoryAt(dir);gateway.recordEvents(events)
  const life=createLifeReflection({dataDir:dir,now:fixtureNow,getConfig:config,memoryGateway:gateway,getAccountTag:()=>ACCOUNT_TAG,logger:{warn(){}},
   invokeModel:async()=>{calls++;return JSON.stringify({memories:[{candidate_ids:life.list('pending').map(x=>x.id),insight:'我发现过去反复接触独立游戏开发的经历令我更关注创作过程。',behavior:'下次遇到相关主题，我希望先了解真实创作内容再表达看法。',importance:.78}]})},
   commitMemories:items=>{writes++;const r=mem.addReflectedMemories(items);original=readFileSync(life.file,'utf8');writeFileSync(life.file,'{broken');return r},onResult:()=>{reports++}})
  life.addEvents(events);const r=await life.reflect({force:true});assert.equal(r.ok,false);assert.equal(r.failureCode,'reflection-storage-failed');assert.equal(reports,0);assert.equal(mem.list().length,1)
  writeFileSync(life.file,original);const recovered=await life.reflect({force:true});assert.equal(recovered.ok,true);assert.equal(calls,1);assert.equal(writes,1);assert.equal(reports,1);assert.equal(life.status().pending,0);assert.equal(mem.list().length,1)
 }finally{gateway.close();rmSync(dir,{recursive:true,force:true})}
})

test('dev116: delayed candidate settlement cannot release the previous account result',async()=>{
 const dir=temp(),gateway=createLifeMemoryGateway({dataDir:dir,now:fixtureNow,getConfig:config,getAccountTag:()=>ACCOUNT_TAG});let calls=0,writes=0,reports=0,original,tag=ACCOUNT_TAG
 try{
  const mem=memoryAt(dir);gateway.recordEvents(events)
  const life=createLifeReflection({dataDir:dir,now:fixtureNow,getConfig:config,memoryGateway:gateway,getAccountTag:()=>tag,logger:{warn(){}},
   invokeModel:async()=>{calls++;return JSON.stringify({memories:[{candidate_ids:life.list('pending').map(x=>x.id),insight:'我发现过去反复接触独立游戏开发的经历令我更关注创作过程。',behavior:'下次遇到相关主题，我希望先了解真实创作内容再表达看法。',importance:.78}]})},
   commitMemories:items=>{writes++;const r=mem.addReflectedMemories(items);original=readFileSync(life.file,'utf8');writeFileSync(life.file,'{broken');return r},onResult:()=>{reports++}})
  life.addEvents(events);const r=await life.reflect({force:true});assert.equal(r.ok,false);assert.equal(r.failureCode,'reflection-storage-failed');assert.equal(reports,0);assert.equal(mem.list().length,1)
  writeFileSync(life.file,original);tag='b'.repeat(16);const recovered=await life.reflect({force:true});assert.equal(recovered.ok,false);assert.equal(recovered.memoryIds,undefined);assert.equal(recovered.note,undefined);assert.equal(calls,1);assert.equal(writes,1);assert.equal(reports,0);assert.equal(life.status().pending,0);assert.equal(mem.list().length,1)
 }finally{gateway.close();rmSync(dir,{recursive:true,force:true})}
})

// Public reflection must preserve a distinct identity for each accepted slot,
// even when the selected batch is longer than the identity store's key limit.
test('long public reflection batch stores all distinct slots and preserves replay/deletion guards',async()=>{
 const dir=temp();let gateway;try{
  const mem=memoryAt(dir);gateway=createLifeMemoryGateway({dataDir:dir,now:fixtureNow,getConfig:config,getAccountTag:()=>ACCOUNT_TAG})
  const batch=Array.from({length:14},(_,i)=>({kind:'watch',accountTag:ACCOUNT_TAG,at:fixtureNow()-60000-i,bvid:'BV'+String(i+100).padStart(10,'0'),title:'真实公开作品 '+i,key:'watch:long-batch:'+i}))
  gateway.recordEvents(batch);let submitted=[]
  const life=createLifeReflection({dataDir:dir,now:fixtureNow,getConfig:config,memoryGateway:gateway,getAccountTag:()=>ACCOUNT_TAG,logger:{warn(){}},invokeModel:async prompt=>{
   const candidates=JSON.parse(prompt.match(/\n<candidate_data>\s*([\s\S]*?)\s*<\/candidate_data>/)[1]);assert.ok(candidates.length>=11)
   return JSON.stringify({memories:[
    {candidate_ids:[candidates[0].id],insight:'我发现绘画可以借助不同色彩表达复杂感受',behavior:'以后遇到绘画作品我会留意色彩搭配'},
    {candidate_ids:[candidates[1].id],insight:'我理解了音乐节奏能让作品产生不同的空间感',behavior:'下次欣赏音乐时我会关注节奏变化'},
    {candidate_ids:[candidates[2].id],insight:'我意识到纪录片需要尊重被记录者的真实生活',behavior:'今后观看纪录片我会注意叙事角度'}]})
  },commitMemories:items=>{submitted=items;return mem.addReflectedMemories(items)}})
  life.addEvents(batch);const r=await life.reflect({force:true});assert.equal(r.qualityAccepted,3,JSON.stringify(r));assert.equal(r.created,3);assert.equal(r.storageDuplicates,0)
  assert.equal(new Set(submitted.map(x=>x.sourceKey)).size,3);assert.ok(submitted.every(x=>x.sourceKey.length<220&&x.legacySourceKey.length===220));assert.equal(new Set(submitted.map(x=>x.legacySourceKey)).size,1)
  assert.equal(mem.addReflectedMemories(submitted).added,0);assert.equal(mem.addReflectedMemories(submitted).rows.length,3)
  const row=mem.list('',20).find(x=>x.sourceKey===submitted[0].sourceKey);assert.ok(row);assert.equal(mem.remove(row.id),true);assert.equal(mem.addReflectedMemories(submitted).added,0);assert.equal(mem.list('',20).some(x=>x.sourceKey===submitted[0].sourceKey),false)
  // Old truncated key in the same store must not be retroactively expanded
  // into several different new memories, or gain new evidence pointers.
  const legacy={...submitted[0],text:'我发现不同的材料各有自己的表达价值；今后会尝试理解材料本身',sourceKey:submitted[0].legacySourceKey,legacySourceKey:undefined};assert.equal(mem.addReflectedMemories([legacy]).added,1)
  const old=mem.list('',20).find(x=>x.sourceKey===legacy.sourceKey);assert.ok(old);assert.equal(mem.addReflectedMemories(submitted).rows.length,0)
  assert.deepEqual(mem.list('',20).find(x=>x.id===old.id).evidenceKeys,old.evidenceKeys);assert.equal(mem.remove(old.id),true);assert.equal(mem.addReflectedMemories(submitted).rows.length,0)
 }finally{gateway?.close();rmSync(dir,{recursive:true,force:true})}
})
