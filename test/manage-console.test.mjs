import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {Readable} from 'node:stream'
import {gunzipSync} from 'node:zlib'
import {validateBackup} from '../lib/data-backup.mjs'
import {planRuntimeControl,runtimeControls} from '../lib/runtime-controls.mjs'
import {apply} from './helpers/ready-host.mjs'

function fixture(){
 const home=mkdtempSync(join(tmpdir(),'bili-console-'))
 let handler=null;const effects=new Map()
 const ctx={get:k=>k==='dshHomePath'?(...xs)=>join(home,...xs):undefined,
   logger:{info(){},warn(){}},tools:{register(){}},connection:{requestRejection(){},admit(){return {peer:{principal:{kind:'owner'}}}}},webServer:{register(x){handler=x.handler;return {dispose(){}}}},effect:(f,name)=>{const dispose=f();effects.set(name,dispose);return dispose},settings:{describe(){return []}}}
 apply(ctx,{})
 async function call(method,path,body,headers={host:'127.0.0.1:7012'},options={}){
   const req=Readable.from(body?[Buffer.from(JSON.stringify(body))]:[])
   req.url='/api/bili-duty/'+path;req.method=method;req.headers=headers;if(options.local)req.socket={remoteAddress:'127.0.0.1'}
   let code,headersOut,payload=''
   const res={writeHead(c,h){code=c;headersOut=h},end(x){payload+=String(x??'')}};if(options.stream)res.write=x=>{payload+=String(x);return true}
   await handler(req,res)
   return {code,headers:headersOut,text:payload,json(){return JSON.parse(payload)}}
 }
 return {home,call,effects,close:()=>rmSync(home,{recursive:true,force:true})}
}

test('manage HTML and JS are served from same DSH route without extra port or process',async()=>{
 const fx=fixture();try{
   const h=await fx.call('GET','manage')
   assert.equal(h.code,200)
   assert.match(h.headers['content-type'],/text\/html/)
   assert.match(h.headers['content-security-policy'],/script-src 'self'/)
   assert.match(h.headers['content-security-policy'],/img-src 'self'/,'same-origin image previews must be allowed by CSP')
   assert.match(h.text,/成长记忆/)
   assert.match(h.text,/id="panel-meme"[\s\S]*?鱼鱼的认知[\s\S]*?网络文化[\s\S]*?id="meme-list"/)
   assert.doesNotMatch(h.text,/data-tab="meme"[^>]*>梗知识库/)
   assert.match(h.text,/历史严格审核记录（只读/)
   assert.match(h.text,/manage\.js/)
   assert.match(h.text,/开发者工具/)
   assert.match(h.text,/运行日志/)
   const startup=(await fx.call('GET','onboarding/status')).json()
   const settings=(await fx.call('GET','status?view=settings')).json()
   assert.deepEqual(startup.feedback,settings.feedback)
   const link=new URL(startup.feedback.href)
   assert.equal(link.host,'vcnbh20kvei6.feishu.cn')
   assert.equal(link.searchParams.get('prefill_插件版本'),JSON.parse(readFileSync(new URL('../package.json',import.meta.url))).version)
   assert.ok(h.text.includes(link.origin+link.pathname))
   assert.match(h.text,/后台私信/)
   assert.match(h.text,/最近评论/)
   assert.match(h.text,/测试私信接口连接/)
   const js=await fx.call('GET','manage.js')
   assert.equal(js.code,200)
   assert.match(js.headers['content-type'],/javascript/)
   assert.match(js.text,/meme-memory\/review/)
   assert.match(js.text,/dm-approvals/)
   assert.match(js.text,/mention-diagnostics/)
   assert.match(js.text,/meme-diagnostics/)
   assert.match(js.text,/recent-comments/)
   assert.match(js.text,/dm-recent/)
   assert.ok(!js.text.includes('.innerHTML ='))
   assert.ok(!h.text.includes('18763'))
   const recentComments=await fx.call('GET','recent-comments?limit=20')
   assert.equal(recentComments.code,200)
   assert.equal(recentComments.json().ok,true)
   assert.ok(Array.isArray(recentComments.json().rows))
   const dmRecent=await fx.call('GET','dm-recent')
   assert.equal(dmRecent.code,200)
   assert.equal(dmRecent.json().ok,true)
   assert.ok(Array.isArray(dmRecent.json().conversations))
   const dmNetwork=await fx.call('POST','dm-network-check',{})
   assert.equal(dmNetwork.code,200)
   assert.equal(dmNetwork.json().ok,false)
   assert.match(dmNetwork.json().error,/登录凭证/)
   const client=await import('node:fs').then(m=>m.readFileSync(new URL('../client.js',import.meta.url),'utf8'))
   assert.match(client,/const onOpenManage = async/)
   assert.match(client,/fetch\(path, \{credentials: 'same-origin'/)
   assert.match(client,/window\.location\.assign\(insideTarget\)/);assert.match(client,/insideTarget=path\+\(safeTab/);assert.doesNotMatch(client,/link\.href=insideTarget;link\.target='_self'/);assert.match(client,/desktop&&inside\)throw Error/ )
 }finally{fx.close()}
})


test('最近评论 API 只返回判重表中保存的 BV/rpid/时间/短摘要',async()=>{
 const fx=fixture();try{
   const seen=join(fx.home,'bili-duty','seen.md')
   writeFileSync(seen,[
     '# 视频判重表',
     '## 评论记录',
     '| BV | rpid | root | 时间 | 正文前20字 |',
     '|---|---:|---:|---|---|',
     '| BV1234567890 | 321798740304 | 0 | 2026-10-25T10:00:00 | 白米饭都拿出来了 |',
     '## 看过的视频',
   ].join('\n'),'utf8')
   const res=await fx.call('GET','recent-comments?limit=10')
   assert.equal(res.code,200)
   assert.equal(res.json().rows.length,1)
   assert.equal(res.json().rows[0].bvid,'BV1234567890')
   assert.equal(res.json().rows[0].rpid,'321798740304')
   assert.match(res.json().rows[0].snippet,/白米饭都拿出来了/)
 }finally{fx.close()}
})

test('management page API rejects different localhost port and hostile web origin',async()=>{
 const fx=fixture();try{
   const hostile=await fx.call('GET','manage',undefined,{host:'127.0.0.1:7012',origin:'https://evil.example'})
   assert.equal(hostile.code,403)
   const otherPort=await fx.call('POST','persona-growth',{action:'add',type:'style',text:'明显可用的主人纠正经验'},
    {host:'127.0.0.1:7012',origin:'http://127.0.0.1:9812'})
   assert.equal(otherPort.code,403)
   const okay=await fx.call('POST','persona-growth',{action:'add',type:'style',text:'明显可用的主人纠正经验'},
    {host:'127.0.0.1:7012',origin:'http://127.0.0.1:7012'})
   assert.equal(okay.code,200)
 }finally{fx.close()}
})

test('meme moderation invalid writes are rejected; empty library is safe',async()=>{
 const fx=fixture();try{
   const listing=await fx.call('GET','meme-memory?q=奶蛙')
   assert.equal(listing.code,200)
   assert.equal(listing.json().total,0)
   const roles=await fx.call('GET','meme-memory?view=roles&offset=0&q=奶蛙')
   assert.equal(roles.code,200)
   assert.deepEqual(roles.json().entries,[])
   for(const query of ['view=roles&offset=-1','view=delete','view=works&offset=1.7']){
     const error=await fx.call('GET','meme-memory?'+query)
     assert.equal(error.code,400)
   }
   const bad=await fx.call('POST','meme-memory/review',{id:-3,status:'approved'})
   assert.equal(bad.code,400)
 }finally{fx.close()}
})


test('管理中心拒绝开启旧版人工私信审批，历史旧配置只能显式关闭',async()=>{
 const fx=fixture();try{
  const initial=(await fx.call('GET','config')).json();
  assert.equal(initial.ok,true);
  const rejected=await fx.call('POST','config',{dmApprovalEnabled:true,dmApprovalPhrase:'白饭🍚'});
  assert.equal(rejected.code,409);
  assert.match(rejected.json().error,/人工严格私信审批已停止/);
  const change=await fx.call('POST','config',{dmApprovalEnabled:false,dmApprovedDailyLimit:3,dmApprovedTotalLimit:12});
  assert.equal(change.code,200);
  const saved=(await fx.call('GET','config')).json().config;
  assert.equal(saved.dmApprovalEnabled,false);
  assert.equal(saved.dmApprovedDailyLimit,undefined,'已移除获批用户个人每日限额，不得继续暗中保存');
  assert.equal(saved.dmApprovedTotalLimit,undefined,'已移除获批用户个人累计限额，不得继续暗中保存');
 }finally{fx.close()}
});

test('runtime controls and logs require owner intent and return actual persisted pause state',async()=>{
 const fx=fixture();try{
  const headers={host:'127.0.0.1:7012','x-dafeiyu-management-intent':'1'};
  assert.equal((await fx.call('GET','runtime-controls')).code,403);
  const before=await fx.call('GET','runtime-controls',undefined,headers);assert.equal(before.code,200);assert.equal(before.json().repliesEnabled,true);
  const result=await fx.call('POST','runtime-controls',{control:'replies',enabled:false,revision:before.json().revision},headers);assert.equal(result.code,200,result.text);assert.equal(result.json().localVerified,true);assert.equal(result.json().repliesEnabled,false);assert.equal(result.json().lifeMode,before.json().lifeMode);assert.equal(result.json().lifeEnabled,before.json().lifeEnabled);
  assert.equal((await fx.call('POST','runtime-controls',{control:'replies',enabled:true,revision:before.json().revision},headers)).code,409);
  assert.equal((await fx.call('GET','runtime-controls',undefined,headers)).json().repliesEnabled,false);
  const log=await fx.call('GET','runtime-logs?level=error&export=1',undefined,headers);assert.equal(log.code,200);assert.equal(log.json().rawIncluded,false);
  assert.equal((await fx.call('GET','runtime-logs',undefined,{...headers,origin:'https://example.org'})).code,403);
 }finally{fx.close()}
})


test('local backup HTTP exports deliver real stages, final on-disk receipt and legacy JSON; invalid directory never reports completion',async()=>{
 const fx=fixture();const headers={host:'127.0.0.1:7012','x-dafeiyu-management-intent':'1',accept:'application/x-ndjson'},opts={local:true,stream:true}
 try{
  const blocked=await fx.call('POST','main-session/memory/backup/export',{},headers,opts);const events=blocked.text.trim().split('\n').map(JSON.parse);assert.equal(events.at(-1).type,'error');assert.equal(events.some(e=>e.type==='result'),false)
  const dir=join(fx.home,'backups');const loc=await fx.call('POST','data-backup/location',{directory:dir},headers,opts);assert.equal(loc.code,200,loc.text)
  const exported=await fx.call('POST','main-session/memory/backup/export',{},headers,opts);assert.match(exported.headers['content-type'],/ndjson/)
  const lines=exported.text.trim().split('\n').map(JSON.parse);assert.deepEqual(lines.filter(e=>e.type==='progress').map(e=>e.stage),['prepare','files','manifest','publish']);const final=lines.at(-1);assert.equal(final.type,'result',exported.text);assert.equal(JSON.parse(readFileSync(final.data.filePath,'utf8')).format,'dafeiyu-life-memory-backup')
  const legacy=await fx.call('POST','main-session/memory/backup/export',{},headers,{local:true});assert.equal(legacy.json().ok,true);assert.ok(legacy.json().filePath)
  const business=await fx.call('POST','data-backup/export',{},headers,opts);const stages=business.text.trim().split('\n').map(JSON.parse);assert.equal(stages.at(-1).type,'result',business.text);assert.deepEqual(stages.filter(e=>e.type==='progress').map(e=>e.stage),['prepare','sqlite','files','manifest','publish']);assert.ok(stages.at(-1).data.filePath.endsWith('.json.gz'));const bundle=JSON.parse(gunzipSync(readFileSync(stages.at(-1).data.filePath)));assert.equal(validateBackup(bundle).integrity,'sha256-verified');assert.equal(bundle.version,JSON.parse(readFileSync(new URL('../package.json',import.meta.url),'utf8')).version)
  const master=await fx.call('GET','runtime-controls',undefined,headers);const pause=await fx.call('POST','runtime-controls',{control:'master',enabled:false,revision:master.json().revision},headers);assert.equal(pause.code,200,pause.text);assert.equal(pause.json().masterEnabled,false);assert.equal((await fx.call('GET','config')).json().config.masterEnabled,false)
 }finally{fx.close()}
})

test('shared native runtime mode saves only explicit local owner intent; current mode remains until restart',async()=>{
 const fx=fixture();try{
  const headers={host:'127.0.0.1:7012','x-dafeiyu-management-intent':'1'},opts={local:true};
  assert.equal((await fx.call('POST','runtime-local-model-mode',{mode:'cpu'},headers)).code,403);
  assert.equal((await fx.call('POST','runtime-local-model-mode',{mode:'cpu'},undefined,opts)).code,403);
  assert.equal((await fx.call('POST','runtime-local-model-mode',{mode:'gpu'},headers,opts)).code,400);
  assert.equal((await fx.call('GET','runtime-vision-attempt?traceId=x&ref=y',undefined,headers,opts)).code,403);
  const result=await fx.call('POST','runtime-local-model-mode',{mode:'cpu'},headers,opts);assert.equal(result.code,200,result.text);assert.equal(result.json().restartRequired,true);
  for(const path of ['embedding/status','llama-vision/status']){const r=await fx.call('GET',path);assert.equal(r.code,200,r.text);assert.equal(r.json().requestedRuntimeMode,'cpu');assert.equal(r.json().runtime.mode,'auto');}
  assert.equal((await fx.call('POST','runtime-local-model-mode',{mode:'auto'},headers,opts)).json().restartRequired,false);
 }finally{fx.close()}
})

test('plugin status uses local owner management fence and returns only bounded read-only projections',async()=>{
 const fx=fixture();try{
   const headers={host:'127.0.0.1:7012','x-dafeiyu-management-intent':'1'}
   assert.equal((await fx.call('GET','runtime-status')).code,403)
   assert.equal((await fx.call('GET','runtime-status',undefined,{...headers,origin:'https://evil.example'})).code,403)
   const result=await fx.call('GET','runtime-status',undefined,headers,{local:true})
   assert.equal(result.code,200,result.text);const data=result.json()
   assert.equal(data.ok,true);assert.ok(Number.isFinite(data.at));assert.equal(data.resources.cpu,null)
   assert.ok(data.resources.ram.total>0);assert.ok(data.resources.ram.used>=0)
   assert.deepEqual(Object.keys(data).sort(),['at','backup','bridge','health','life','models','ok','platform','pluginBuild','resources','runtime','storage'].sort())
   assert.doesNotMatch(result.text,/"(?:config|credential|apiKey|selectedId|sessions|answer|modelPath|home|root|target|port)"/)
   const next=await fx.call('GET','runtime-status',undefined,headers,{local:true});assert.equal(next.code,200)
   assert.ok(next.json().resources.cpu===null||next.json().resources.cpu>=0&&next.json().resources.cpu<=100)
   const logs=await fx.call('GET','runtime-logs',undefined,headers,{local:true});assert.equal(logs.code,200)
 }finally{fx.close()}
})

test('resource sampling distinguishes absent counters, multi-GPU totals and invalid vendor output',async()=>{
 const {cpuSample,parseNvidiaMemory}=await import('../lib/system-health-projection.mjs')
 assert.equal(cpuSample(null,{count:4,total:100,idle:60}),null)
 assert.equal(cpuSample({count:4,total:100,idle:60},{count:4,total:200,idle:130}),30)
 assert.equal(cpuSample({count:4,total:100,idle:60},{count:8,total:200,idle:130}),null)
 assert.equal(cpuSample({count:4,total:100,idle:60},{count:4,total:99,idle:61}),null)
 assert.deepEqual(parseNvidiaMemory('1024, 8192\r\n2048, 4096\r\n'),{used:3072*1048576,total:12288*1048576,count:2,source:'nvidia-smi'})
 for(const text of ['', 'N/A, 8192','9000, 8192','0, 0','1, 10\nN/A, 20'])assert.equal(parseNvidiaMemory(text),null,text)
})

test('video vision runtime control persists a new epoch without changing speech or replies',async()=>{
 const fx=fixture(),headers={host:'127.0.0.1:7012','x-dafeiyu-management-intent':'1'}
 try{
  const config=await fx.call('POST','config',{visionEnabled:true,transcribe:true});assert.equal(config.code,200,config.text)
  const path=join(fx.home,'bili-duty','.bili-duty-video-vision.json'),original=JSON.parse(readFileSync(path,'utf8'))
  assert.equal(original.enabled,true)
  const before=(await fx.call('GET','runtime-controls',undefined,headers)).json();assert.equal(before.visionEnabled,true)
  const result=await fx.call('POST','runtime-controls',{control:'vision',enabled:false,revision:before.revision},headers)
  assert.equal(result.code,200,result.text);assert.equal(result.json().visionEnabled,false);assert.equal(result.json().localVerified,true)
  const after=JSON.parse(readFileSync(path,'utf8'));assert.equal(after.enabled,false);assert.notEqual(after.epoch,original.epoch)
  const stored=(await fx.call('GET','config')).json().config;assert.equal(stored.transcribe,true);assert.equal(stored.visionEnabled,false)
  assert.equal(result.json().repliesEnabled,before.repliesEnabled)
  assert.equal((await fx.call('POST','runtime-controls',{control:'vision',enabled:true,revision:before.revision},headers)).code,409)
 }finally{fx.close()}
})


test('video preference can be re-enabled even with master paused; runtime remains unavailable',async()=>{
 const fx=fixture(),headers={host:'127.0.0.1:7012','x-dafeiyu-management-intent':'1'}
 try{
  const first=(await fx.call('GET','runtime-controls',undefined,headers)).json()
  const paused=await fx.call('POST','runtime-controls',{control:'master',enabled:false,revision:first.revision},headers);assert.equal(paused.code,200,paused.text)
  const off=await fx.call('POST','runtime-controls',{control:'vision',enabled:false,revision:paused.json().revision},headers);assert.equal(off.code,200,off.text)
  const on=await fx.call('POST','runtime-controls',{control:'vision',enabled:true,revision:off.json().revision},headers)
  assert.equal(on.code,200,on.text);assert.equal(on.json().visionEnabled,true);assert.equal(on.json().visionAvailable,false);assert.equal(on.json().masterEnabled,false)
  assert.equal(on.json().localVerified,true);assert.equal((await fx.call('GET','config')).json().config.visionEnabled,true)
  const js=await fx.call('GET','manage.js');assert.equal(js.code,200);assert.match(js.text,/vision\.disabled=typeof state\.visionEnabled!=='boolean';/)
 }finally{fx.close()}
})


test('MCP integrity endpoint names mismatch, rejects unconfirmed repair and returns verified installed bytes',async()=>{
 const fx=fixture(),headers={host:'127.0.0.1:7012','x-dafeiyu-management-intent':'1'}
 try{
  const file=join(fx.home,'bili-duty','shared_read_budget.py'),old='# fixture old module\n';writeFileSync(file,old)
  const before=await fx.call('GET','mcp-integrity');assert.equal(before.code,200,before.text);assert.equal(before.json().matched,false)
  assert.deepEqual(before.json().files.filter(x=>!x.matched).map(x=>x.name),['shared_read_budget.py'])
  assert.equal((await fx.call('POST','mcp-integrity',{confirm:'BACKUP_AND_INSTALL_BUNDLED_MCP'})).code,403)
  assert.equal((await fx.call('POST','mcp-integrity',{confirm:'BACKUP_AND_INSTALL_BUNDLED_MCP'},{...headers,origin:'https://example.org'})).code,403)
  assert.equal((await fx.call('POST','mcp-integrity',{confirm:false},headers)).code,409);assert.equal(readFileSync(file,'utf8'),old)
  const result=await fx.call('POST','mcp-integrity',{confirm:'BACKUP_AND_INSTALL_BUNDLED_MCP'},headers);assert.equal(result.code,200,result.text);assert.equal(result.json().backupCreated,true)
  assert.equal((await fx.call('GET','mcp-integrity')).json().matched,true)
  assert.equal(readFileSync(file,'utf8'),readFileSync(new URL('../vendor/bilibili-mcp/shared_read_budget.py',import.meta.url),'utf8'))
 }finally{fx.close()}
})

test('运行期间必需语义模型被删除，持久关闭总开关并拒绝恢复',async()=>{
 const fx=fixture(),headers={host:'127.0.0.1:7012','x-dafeiyu-management-intent':'1'}
 try{
  const fs=await import('node:fs'),root=join(fx.home,'bili-duty'),cfg=join(root,'config.json')
  const file=join(root,'embedding-runtime','Qwen3-Embedding-0.6B-Q8_0.gguf')
  fs.mkdirSync(join(file,'..'),{recursive:true});fs.writeFileSync(file,'');fs.truncateSync(file,639150592)
  fs.writeFileSync(cfg,JSON.stringify({masterEnabled:true,mainSessionMemoryEmbeddingEnabled:true,_set:['masterEnabled','mainSessionMemoryEmbeddingEnabled']}))
  const before=(await fx.call('GET','runtime-controls',undefined,headers)).json();assert.equal(before.masterEnabled,false,'a sparse unstarted model is not ready');assert.equal(before.masterAvailable,false)
  // Simulate a durable native ON preference independently of UI admission.
  fs.writeFileSync(cfg,JSON.stringify({masterEnabled:true,mainSessionMemoryEmbeddingEnabled:true,_set:['masterEnabled','mainSessionMemoryEmbeddingEnabled']}))
  fs.unlinkSync(file)
  await new Promise(r=>setTimeout(r,4400))
  assert.equal(JSON.parse(fs.readFileSync(cfg)).masterEnabled,false,"independent health timer persists pause without UI request")
  const after=(await fx.call('GET','runtime-controls',undefined,headers)).json();assert.equal(after.masterEnabled,false);assert.match(after.semanticIssue,/embedding-model-/);assert.equal(after.masterAvailable,false)
  assert.equal(JSON.parse(fs.readFileSync(cfg)).masterEnabled,false);assert.ok(fs.existsSync(join(root,'.bili-duty-paused')))
  const res=await fx.call('POST','runtime-controls',{control:'master',enabled:true,revision:after.revision},headers);assert.notEqual(res.code,200,res.text)
 }finally{fx.close()}
})

 test('旧版用户未配置必需语义模型也必须持久暂停，快速设置不能绕过准入',async()=>{
 const fx=fixture(),headers={host:'127.0.0.1:7012','x-dafeiyu-management-intent':'1'}
 try{
  const root=join(fx.home,'bili-duty'),file=join(root,'config.json')
  writeFileSync(file,JSON.stringify({masterEnabled:true,_set:['masterEnabled']}))
  const before=(await fx.call('GET','runtime-controls',undefined,headers)).json()
  assert.equal(before.masterEnabled,false);assert.equal(before.masterAvailable,false);assert.equal(before.semanticIssue,'embedding-model-disabled')
  assert.equal(JSON.parse(readFileSync(file)).masterEnabled,false)
  const result=await fx.call('POST','runtime-controls',{control:'master',enabled:true,revision:before.revision},headers)
  assert.notEqual(result.code,200)
 }finally{fx.close()}
})

// A late status request during normal unload must not overwrite the user's ON preference.
test('语义运行时退出期间拒绝晚到读取且不持久关闭总开关',async()=>{
 const fx=fixture(),headers={host:'127.0.0.1:7012','x-dafeiyu-management-intent':'1'}
 let stopping
 try{
  const root=join(fx.home,'bili-duty'),file=join(root,'config.json')
  writeFileSync(file,JSON.stringify({masterEnabled:true,mainSessionMemoryEmbeddingEnabled:true,_set:['masterEnabled','mainSessionMemoryEmbeddingEnabled']}))
  const dispose=fx.effects.get('bili-duty: 本地 Embedding Runtime 关闭');assert.equal(typeof dispose,'function');stopping=dispose()
  const after=await fx.call('GET','runtime-controls',undefined,headers)
  assert.equal(after.code,503,after.text);assert.equal(after.json().ok,false);assert.match(after.json().error,/正在安全停止/)
  assert.equal(JSON.parse(readFileSync(file,'utf8')).masterEnabled,true,'late request must preserve durable user intent')
  await stopping
  assert.equal(JSON.parse(readFileSync(file,'utf8')).masterEnabled,true,'normal unload must preserve durable user intent')
 }finally{try{await stopping}finally{fx.close()}}
})

test('active Life and video settings are independent of the interaction reply pause',()=>{
 const cfg={masterEnabled:true,lifeAgentMode:'active',autonomousPlannerEnabled:true,interactionRepliesEnabled:true,autoComment:true};const before=runtimeControls(cfg,'fixture',true)
 const patch=planRuntimeControl(cfg,{control:'replies',enabled:false,revision:before.revision},'fixture',true);assert.deepEqual(patch,{interactionRepliesEnabled:false});const after=runtimeControls({...cfg,...patch},'fixture',true);assert.equal(after.lifeRunning,true);assert.equal(after.lifeEnabled,true);assert.equal(after.repliesEnabled,false)
})
