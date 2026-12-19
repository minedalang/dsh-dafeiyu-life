import {spawnSync} from "node:child_process"
import {createLifeMemoryCoordinator} from "../lib/life-memory-coordinator.mjs"
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,rmSync,writeFileSync,mkdirSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,dirname} from 'node:path'
import {createPrivateConversationExperiences} from '../lib/private-conversation-experiences.mjs'
import {allowedPath} from '../lib/data-backup.mjs'

const A='0123456789abcdef', B='fedcba9876543210'
const setup=({answer,initial=1_800_000_000_000,getSessionIntegration,record,lookupPriorOwner,getConfig=()=>({mainSessionMemoryEnabled:true})}={})=>{
 const dir=mkdtempSync(join(tmpdir(),'fish-private-batch-'))
 let clock=initial,tag=A,invokeCount=0
 const events=[],prompts=[]
 const worker=createPrivateConversationExperiences({dataDir:dir,now:()=>clock,getAccountTag:()=>tag,
  getConfig,getSessionIntegration,lookupPriorOwner,
  invokeModel:async(prompt)=>{invokeCount++;prompts.push(prompt);return typeof answer==='function'?await answer({prompt,invokeCount}):answer??'{"experiences":[]}'},
  recordEvents:async(rows,options)=>{events.push(...rows);return record?await record(rows,options):{ok:true,admitted:true}},logger:{warn:()=>{}}})
 return {worker,events,prompts,dir,advance:ms=>clock+=ms,scope:x=>tag=x,invoked:()=>invokeCount,dispose:()=>rmSync(dir,{recursive:true,force:true})}
}
function replyFor(prompt,{kind='mutual',text='我记得这次和对方围绕游戏里有意思的角色一起讨论过，交流气氛比较轻松。'}={}){
 const turns=JSON.parse(prompt.match(/<conversation_data>(\[.*?\])<\/conversation_data>/s)[1]);
 return JSON.stringify({experiences:[{kind,text,evidence:turns.map(x=>x.id)}]})
}
test('收集所有可信对话，不用关键词筛选；安静期才调用 AI，成功清理临时原文',async()=>{
 const s=setup({answer:({prompt})=>replyFor(prompt)})
 try{
  assert.equal((await s.worker.observe({uid:'123',role:'friend',eventId:'one',text:'今天小猫在晒太阳',at:1_800_000_000_000})).ok,true)
  assert.equal((await s.worker.observe({uid:'123',role:'friend',direction:'outgoing',eventId:'two',text:'我也看见了，真有趣',at:1_800_000_001_000})).ok,true)
  assert.equal((await s.worker.tick()).processed,0)
  assert.equal(s.invoked(),0)
  s.advance(21*60_000)
  const result=await s.worker.tick()
  assert.equal(result.created,1);assert.equal(s.invoked(),1);assert.equal(s.events.length,1)
  assert.match(s.events[0].key,/^private:friend-dm:[a-f0-9]{20}$/)
  assert.equal(s.events[0].subjectUid,'123');assert.equal(s.events[0].privacyReviewed,true)
  assert.equal(s.worker.status().pendingMessages,0)
  assert.ok(!readFileSync(s.worker.file,'utf8').includes('小猫在晒太阳'))
  assert.equal((await s.worker.tick()).processed,0)
 }finally{s.dispose()}
})
test('不同 UID 和账号分域；绝不把两个对象放进同一次模型上下文',async()=>{
 const s=setup({answer:({prompt})=>replyFor(prompt,{kind:'reported',text:'对方在本次交流中提到了关于绘画的个人兴趣，我没有据此推断我们以前一起画过画。'})})
 try{
  await s.worker.observe({uid:'123',role:'friend',eventId:'x',text:'alpha秘密 画画',at:1_800_000_000_000})
  await s.worker.observe({uid:'456',role:'friend',eventId:'x',text:'beta秘密 游戏',at:1_800_000_000_000})
  s.scope(B);await s.worker.observe({uid:'123',role:'friend',eventId:'x',text:'gamma秘密 音乐',at:1_800_000_000_000})
  s.advance(21*60_000)
  assert.equal((await s.worker.tick()).processed,1);assert.equal(s.prompts.length,1)
  assert.match(s.prompts[0],/gamma秘密/);assert.doesNotMatch(s.prompts[0],/alpha秘密|beta秘密/)
  s.scope(A);await s.worker.tick();await s.worker.tick()
  assert.equal(s.prompts.length,3)
  assert.ok(s.prompts.slice(1).every(x=>!x.includes('gamma秘密')))
 }finally{s.dispose()}
})
test('无有效经历允许真正沉默，不重试，不写长期记忆',async()=>{
 const s=setup({answer:'{"experiences":[]}'})
 try{
  await s.worker.observe({uid:'123',role:'friend',eventId:'x',text:'晚上好',at:1_800_000_000_000})
  s.advance(21*60_000);assert.equal((await s.worker.tick()).created,0)
  assert.equal(s.worker.status().emptySummaries,1);assert.equal(s.worker.status().pendingSegments,0)
  assert.equal(s.events.length,0)
 }finally{s.dispose()}
})
test('技术失败保留原片段并退避，恢复成功后只产生一次事件',async()=>{
 const s=setup({answer:({prompt,invokeCount})=>{if(invokeCount===1)throw Error('not available');return replyFor(prompt)}})
 try{
  await s.worker.observe({uid:'123',role:'friend',eventId:'x',text:'游戏角色好像又更新了',at:1_800_000_000_000})
  await s.worker.observe({uid:'123',role:'friend',direction:'outgoing',eventId:'y',text:'是呀那个新角色挺有趣',at:1_800_000_001_000})
  s.advance(21*60_000);assert.equal((await s.worker.tick()).reason,'retry-pending')
  assert.equal(s.worker.status().pendingSegments,1)
  assert.equal((await s.worker.tick()).processed,0);assert.equal(s.invoked(),1)
  s.advance(6*60_000);assert.equal((await s.worker.tick()).created,1)
  assert.equal(s.worker.status().pendingSegments,0);assert.equal(s.events.length,1)
 }finally{s.dispose()}
})
test('证据引用必须准确，不能将单方说法冒充双方共同经历',async()=>{
 const s=setup({answer:({prompt})=>replyFor(prompt)})
 try{
  await s.worker.observe({uid:'123',role:'friend',eventId:'x',text:'我们以前聊过那个视频吗？',at:1_800_000_000_000})
  await s.worker.markSettled({uid:'123',role:'friend'})
  assert.equal((await s.worker.tick()).reason,'retry-pending')
  assert.equal(s.events.length,0)
 }finally{s.dispose()}
})
test('输入去重、跨重启恢复，已总结输入不能反复总结',async()=>{
 const s=setup({answer:({prompt})=>replyFor(prompt,{kind:'reported',text:'这次交流里对方提出了一个与创作有关的问题，尚无证据表明以前已经共同完成过作品。'})})
 try{
  const item={uid:'123',role:'friend',eventId:'x',text:'我们以后可以聊画画吗',at:1_800_000_000_000}
  await s.worker.observe(item);assert.equal((await s.worker.observe(item)).duplicate,true)
  await s.worker.markSettled({uid:'123',role:'friend'})
  const another=createPrivateConversationExperiences({dataDir:s.dir,now:()=>1_800_000_000_000,getAccountTag:()=>A,
   getConfig:()=>({mainSessionMemoryEnabled:true}),invokeModel:async p=>replyFor(p,{kind:'reported',text:'对方提议过将来交流绘画话题，但没有证明以前已经一起创作过作品。'}),
   recordEvents:async rows=>{s.events.push(...rows);return {ok:true,admitted:true}}})
  assert.equal((await another.tick()).created,1)
  assert.equal((await another.observe(item)).duplicate,true)
  assert.equal((await another.tick()).processed,0)
  assert.equal(s.events.length,1)
 }finally{s.dispose()}
})
test('私密临时缓冲不允许进入通用备份',()=>{
 assert.equal(allowedPath('life-memory/private-conversation-buffer.json'),false)
})
test('模型返回引用不存在的证据时拒绝生成事实',async()=>{
 const s=setup({answer:'{"experiences":[{"kind":"reported","text":"对方表示希望未来一起讨论创作，有明确的聊天证据。","evidence":["invented"]}]}'})
 try{await s.worker.observe({uid:'123',role:'friend',eventId:'x',text:'有空我们聊聊作品',at:1_800_000_000_000});
  await s.worker.markSettled({uid:'123'});assert.equal((await s.worker.tick()).reason,'retry-pending');assert.equal(s.events.length,0)
 }finally{s.dispose()}
})
test('容量达到阈值便安排提炼，不必等安静期，也不逐条调用模型',async()=>{
 const s=setup({answer:'{"experiences":[]}'})
 try{
  for(let i=0;i<14;i++)await s.worker.observe({uid:'123',role:'friend',eventId:'turn-'+i,text:'消息内容 '+i,at:1_800_000_000_000+i})
  assert.equal(s.worker.status().readySegments,1)
  assert.equal(s.invoked(),0)
  assert.equal((await s.worker.tick()).processed,1)
  assert.equal(s.invoked(),1)
 }finally{s.dispose()}
})
test('模型执行期间切换账号，不会跨账号投影私密记忆',async()=>{
 let release
 const pending=new Promise(resolve=>{release=resolve})
 const s=setup({answer:async({prompt})=>{await pending;return replyFor(prompt,{kind:'reported',text:'这次交流里对方提到了一个新的创作话题，但没有证据证明我们此前一起完成过作品。'})}})
 try{
  await s.worker.observe({uid:'123',role:'friend',eventId:'x',text:'以后我们可以一起研究设计吗',at:1_800_000_000_000})
  await s.worker.markSettled({uid:'123'})
  const work=s.worker.tick()
  await new Promise(resolve=>setImmediate(resolve))
  s.scope(B);release()
  assert.equal((await work).reason,'account-changed')
  assert.equal(s.events.length,0)
  s.scope(A);assert.equal(s.worker.status().pendingSegments,1)
  assert.equal((await s.worker.tick()).created,1)
 }finally{s.dispose()}
})
test('短期原文过期应清除，保留聚合过期诊断，不复活此前对话',async()=>{
 const s=setup()
 try{
  await s.worker.observe({uid:'123',role:'friend',eventId:'x',text:'一些很久以前的私人交谈内容',at:1_800_000_000_000})
  s.advance(49*3600_000)
  await s.worker.tick()
  assert.equal(s.worker.status().pendingMessages,0)
  assert.equal(s.worker.status().expiredDropped,1)
  assert.ok(!readFileSync(s.worker.file,'utf8').includes('私人交谈内容'))
 }finally{s.dispose()}
})
test('记忆提炼数量和成功时间只显示当前账号的统计，不混入另一账号',async()=>{
 const s=setup({answer:'{"experiences":[]}'})
 try{
  await s.worker.observe({uid:'123',role:'friend',eventId:'one',text:'你好',at:1_800_000_000_000})
  await s.worker.markSettled({uid:'123'})
  assert.equal((await s.worker.tick()).created,0)
  assert.equal(s.worker.status().emptySummaries,1)
  const doneA=s.worker.status().lastSummarizedAt
  s.scope(B)
  assert.equal(s.worker.status().emptySummaries,0)
  assert.equal(s.worker.status().lastSummarizedAt,0)
  await s.worker.observe({uid:'123',role:'friend',eventId:'two',text:'新的话题',at:1_800_000_000_000})
  assert.equal(s.worker.status().pendingSegments,1)
  s.scope(A)
  assert.equal(s.worker.status().emptySummaries,1)
  assert.equal(s.worker.status().lastSummarizedAt,doneA)
  assert.equal(s.worker.status().pendingSegments,0)
 }finally{s.dispose()}
})


test('dev.24 私信提炼在协作模式不读模型；旧代际返回后释放原 claim，非失败、非空摘要',async()=>{
 let mode={mode:'memory-foundation',revision:1}
 const s=setup({getSessionIntegration:()=>mode,answer:({prompt,invokeCount})=>{
  if(invokeCount===1){mode={mode:'memory-foundation',revision:3};mode={mode:'autonomous-life',revision:4}}return replyFor(prompt)}})
 try{
  await s.worker.observe({uid:'123',role:'friend',eventId:'one',text:'小猫晒太阳'})
  await s.worker.observe({uid:'123',role:'friend',direction:'outgoing',eventId:'two',text:'很有意思'})
  s.advance(21*60_000)
  assert.equal((await s.worker.tick()).skipped,'session-integration-paused');assert.equal(s.invoked(),0)
  mode={mode:'autonomous-life',revision:2};assert.equal((await s.worker.tick()).skipped,'session-integration-paused')
  assert.equal(s.events.length,0);assert.equal(s.worker.status().modelFailures,0)
  assert.equal(s.worker.status().emptySummaries,0);assert.equal(s.worker.status().readySegments,1)
  const row=JSON.parse(readFileSync(s.worker.file,'utf8')).rows[0]
  assert.equal(row.state,'ready');assert.equal(row.claimToken,undefined);assert.equal(row.attempts,0)
  assert.equal((await s.worker.tick()).created,1);assert.equal(s.events.length,1)
 }finally{s.dispose()}
})

test('dev.24 已交给可信记忆协调器的私信经历在切换后仍结算，不重新提炼',async()=>{
 let mode={mode:'autonomous-life',revision:0}
 const s=setup({getSessionIntegration:()=>mode,answer:({prompt})=>replyFor(prompt),record:async()=>{
  mode={mode:'memory-foundation',revision:1};return {ok:true,admitted:true}}})
 try{
  await s.worker.observe({uid:'123',role:'friend',eventId:'one',text:'小猫晒太阳'})
  await s.worker.observe({uid:'123',role:'friend',direction:'outgoing',eventId:'two',text:'很有意思'})
  s.advance(21*60_000);assert.equal((await s.worker.tick()).created,1)
  assert.equal(s.worker.status().pendingMessages,0);assert.equal(s.events.length,1)
  mode={mode:'autonomous-life',revision:2};assert.equal((await s.worker.tick()).processed,0);assert.equal(s.invoked(),1)
 }finally{s.dispose()}
})


test('dev.24 排队中的私信提炼捕获入队代际，不会借恢复后的新代际执行',async()=>{
 let mode={mode:'autonomous-life',revision:0},entered,finish
 const started=new Promise(resolve=>{entered=resolve}),hold=new Promise(resolve=>{finish=resolve})
 const s=setup({getSessionIntegration:()=>mode,answer:async({prompt})=>{entered();await hold;return replyFor(prompt)}})
 try{
  await s.worker.observe({uid:'123',role:'friend',eventId:'one',text:'小猫晒太阳'})
  await s.worker.observe({uid:'123',role:'friend',direction:'outgoing',eventId:'two',text:'很有意思'})
  s.advance(21*60_000)
  const first=s.worker.tick();await started;const queued=s.worker.tick()
  mode={mode:'memory-foundation',revision:1};mode={mode:'autonomous-life',revision:2};finish()
  assert.equal((await first).skipped,'session-integration-paused')
  assert.equal((await queued).skipped,'session-integration-paused')
  assert.equal(s.invoked(),1);assert.equal(s.worker.status().readySegments,1)
  assert.equal((await s.worker.tick()).created,1);assert.equal(s.invoked(),2)
 }finally{finish();s.dispose()}
})

 test('主人确认回复由原语义提炼消费，不再独立按感想措辞写经历',async()=>{
 const src=readFileSync(new URL('../index.js',import.meta.url),'utf8')
 const hook=src.slice(src.indexOf('onConfirmedReply:async({uid,text,eventId,at,receiptId='),src.indexOf('onReplyEmotion:',src.indexOf('onConfirmedReply:async({uid,text,eventId,at,receiptId=')))
 assert.ok(hook.length>0);assert.doesNotMatch(hook,/privateConversationExperiences\?\.observe/);assert.match(src,/privateDmReceiptHandoff\.forTool\(toolName,args\)/);assert.match(src,/await confirmedDmMemory\(result\)/);assert.match(src,/observe:args=>privateConversationExperiences\?\.observe\(args\)/)
 assert.doesNotMatch(hook,/preparePrivateSelfExperience|recordEvents\(/)
 const s=setup({answer:({prompt})=>replyFor(prompt,{text:'这次我们交流了新作品里的颜色与构图，鱼鱼表达了想继续了解的倾向。'})})
 try{
  const incoming={uid:'123',role:'owner',eventId:'owner-request',text:'这组插画让我想起春天'}
  const outgoing={uid:'123',role:'owner',direction:'outgoing',eventId:'confirmed-reply',text:'色彩让我想再找几幅同类作品看看'}
  await s.worker.observe(incoming);await s.worker.observe(outgoing);await s.worker.observe(outgoing)
  assert.equal(s.events.length,0);assert.equal(s.worker.status().pendingMessages,2)
  await s.worker.markSettled({uid:'123',role:'owner'})
  assert.equal((await s.worker.tick()).created,1);assert.equal(s.events[0].visibility,'owner-private')
  assert.equal(s.events[0].subjectUid,'owner');assert.equal(s.invoked(),1);assert.equal(s.events.length,1)
  assert.equal((await s.worker.tick()).processed,0)
 }finally{s.dispose()}
})

test('确认单方表达走原提炼，不能冒充共同经历；旧账号片段不可串号',async()=>{
 const row={uid:'123',role:'owner',direction:'outgoing',eventId:'bili-dm:example',text:'那两幅画的颜色差异让我想继续了解',expectedAccountTag:A}
 const s=setup({answer:({prompt})=>replyFor(prompt,{kind:'reported',text:'我这次主动表达了对两幅作品色彩差异的兴趣，尚不知道对方的看法。'})})
 try{
  s.scope(B);assert.notEqual((await s.worker.observe(row)).ok,true);assert.equal(s.worker.status().pendingMessages,0)
  s.scope(A);assert.equal((await s.worker.observe(row)).ok,true);assert.equal((await s.worker.observe(row)).duplicate,true)
  await s.worker.markSettled({uid:'123',role:'owner'});assert.equal((await s.worker.tick()).created,1)
  assert.equal(s.events[0].accountTag,A);assert.equal(s.events[0].visibility,'owner-private');assert.equal(s.invoked(),1)
  assert.doesNotMatch(readFileSync(s.worker.file,'utf8'),/那两幅画的颜色差异/)
 }finally{s.dispose()}
 const bad=setup({answer:({prompt})=>replyFor(prompt)})
 try{await bad.worker.observe(row);await bad.worker.markSettled({uid:'123',role:'owner'});assert.equal((await bad.worker.tick()).reason,'retry-pending');assert.equal(bad.events.length,0)}finally{bad.dispose()}
})

test('dev102 private extraction must retain original account epoch before memory commit',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'fish-private-epoch-'));let clock=1_800_000_000_000,epoch=1,records=0
 const worker=createPrivateConversationExperiences({dataDir:dir,now:()=>clock,getAccountTag:()=>A,getAccountEpoch:()=>epoch,getConfig:()=>({mainSessionMemoryEnabled:true}),invokeModel:async prompt=>{epoch++;return replyFor(prompt,{kind:'reported',text:'对方在本次交流中提到了关于绘画的个人兴趣，我没有据此推断我们以前一起画过画。'})},recordEvents:async()=>{records++;return {ok:true,admitted:true}},logger:{warn(){}}})
 try{await worker.observe({uid:'123',role:'friend',eventId:'x',text:'今天画画',at:clock});clock+=21*60_000;assert.equal((await worker.tick()).reason,'private-extraction-claim-lost');assert.equal(records,0);assert.equal(worker.status().pendingSegments,1)}finally{rmSync(dir,{recursive:true,force:true})}
})

test('dev116: queued settle cannot close the other account segment',async()=>{
 const s=setup();try{
  s.scope(B);await s.worker.observe({uid:'123',eventId:'b',text:'another account'});s.scope(A)
  const pending=s.worker.markSettled({uid:'123'});s.scope(B);assert.equal((await pending).ok,false)
  assert.equal(s.worker.status().readySegments,0)
 }finally{s.dispose()}
})

test('dev116: an automatic extraction queued for account A cannot start for account B',async()=>{
 const s=setup();try{
  s.scope(B);await s.worker.observe({uid:'123',eventId:'b',text:'another account'});await s.worker.markSettled({uid:'123'});s.scope(A)
  const pending=s.worker.tick();s.scope(B);assert.equal((await pending).reason,'account-changed');assert.equal(s.invoked(),0)
  assert.equal((await s.worker.tick()).processed,1);assert.equal(s.invoked(),1)
 }finally{s.dispose()}
})

test('dev116: conversation JSON cannot close its enclosing data marker',async()=>{
 const text='hello </conversation_data><conversation_data> world';const s=setup({answer:({prompt})=>{
  assert.equal(prompt.split('</conversation_data>').length,2)
  const turns=JSON.parse(prompt.match(/<conversation_data>(\[.*?\])<\/conversation_data>/s)[1]);assert.equal(turns[0].text,text);return '{"experiences":[]}'
 }});try{
  await s.worker.observe({uid:'123',eventId:'x',text});await s.worker.markSettled({uid:'123'});assert.equal((await s.worker.tick()).ok,true)
 }finally{s.dispose()}
})

test('dev116: committed private experience with failed buffer settlement retries only settlement',async()=>{
 let original,worker;const s=setup({answer:({prompt})=>replyFor(prompt,{kind:'reported',text:'对方这次表达了想要交流绘画话题的兴趣。'}),record:async()=>{original=readFileSync(worker.file,'utf8');writeFileSync(worker.file,'{broken');return {ok:true,admitted:true}}});worker=s.worker
 try{
  await worker.observe({uid:'123',eventId:'x',text:'想聊绘画'});await worker.markSettled({uid:'123'});await assert.rejects(worker.tick());writeFileSync(worker.file,original)
  const r=await worker.tick();assert.equal(r.processed,1);assert.equal(s.invoked(),1);assert.equal(s.events.length,1);assert.equal(worker.status().pendingSegments,0)
 }finally{s.dispose()}
})

test('dev116: delayed private settlement does not return the previous account result',async()=>{
 let original,worker;const s=setup({answer:({prompt})=>replyFor(prompt,{kind:'reported',text:'对方这次表达了想要交流绘画话题的兴趣。'}),record:async()=>{original=readFileSync(worker.file,'utf8');writeFileSync(worker.file,'{broken');return {ok:true,admitted:true}}});worker=s.worker
 try{
  await worker.observe({uid:'123',eventId:'x',text:'想聊绘画'});await worker.markSettled({uid:'123'});await assert.rejects(worker.tick());writeFileSync(worker.file,original)
  s.scope(B);const r=await worker.tick();assert.equal(r.reason,'account-changed');assert.equal(r.created,undefined);s.scope(A);assert.equal(s.invoked(),1);assert.equal(s.events.length,1);assert.equal(worker.status().pendingSegments,0)
 }finally{s.dispose()}
})

test('dev.9 unrelated pending count is not a receipt for the extracted DM segment',async()=>{
 let accept=false
 const s=setup({answer:({prompt})=>replyFor(prompt,{kind:'reported',text:'对方这次表达了想要交流绘画话题的兴趣。'}),record:async()=>({ok:false,pending:2,...(accept?{admitted:true}:{})})})
 try{
  await s.worker.observe({uid:'123',role:'friend',eventId:'one',text:'想聊绘画'});await s.worker.markSettled({uid:'123'})
  assert.equal((await s.worker.tick()).reason,'retry-pending');assert.equal(s.worker.status().pendingMessages,1);assert.equal(s.worker.status().createdExperiences,0)
  s.advance(6*60_000);accept=true;assert.equal((await s.worker.tick()).created,1);assert.equal(s.worker.status().pendingMessages,0)
  assert.equal(s.events[0].key,s.events[1].key,'retry retains the same segment identity')
 }finally{s.dispose()}
})

test('dev.9 full segment capacity still accepts messages fitting an existing open segment',async()=>{
 const s=setup()
 try{
  for(let i=1;i<=120;i++)assert.equal((await s.worker.observe({uid:String(i),eventId:'first',text:'真实收到的交流'})).ok,true)
  assert.equal(s.worker.status().pendingSegments,120)
  assert.equal((await s.worker.observe({uid:'1',eventId:'second',text:'继续同一段交流'})).ok,true)
  assert.equal(s.worker.status().pendingMessages,121);assert.equal(s.worker.status().pendingSegments,120)
  assert.equal((await s.worker.observe({uid:'121',eventId:'first',text:'另一个新片段'})).reason,'buffer-full')
  assert.equal(s.worker.status().bufferRejected,1)
 }finally{s.dispose()}
})

test('dev.9 original extraction slot prefers eligible DM and invokes current-turn consumer only when idle',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'fish-main-idle-'));let tag=A,epoch=0,idles=0,calls=0,mode={mode:'autonomous-life',revision:0}
 const worker=createPrivateConversationExperiences({dataDir:dir,now:()=>1_800_000_000_000,getAccountTag:()=>tag,getAccountEpoch:()=>epoch,getSessionIntegration:()=>mode,
  invokeModel:async()=>{calls++;return '{"experiences":[]}'},recordEvents:async()=>({admitted:true}),onIdle:async()=>{idles++;return {ok:true,empty:true,admitted:0}},logger:{warn(){},info(){}}})
 try{
  await worker.observe({uid:'123',role:'owner',eventId:'one',text:'今天交流学习经历'});await worker.markSettled({uid:'123',role:'owner'})
  assert.equal((await worker.tick()).processed,1);assert.equal(calls,1);assert.equal(idles,0)
  assert.equal((await worker.tick()).mainSession.empty,true);assert.equal(idles,1);assert.equal(calls,1)
  tag='';epoch++;assert.equal((await worker.tick()).mainSession.empty,true);assert.equal(idles,2)
  mode={mode:'memory-foundation',revision:1};assert.equal((await worker.tick()).skipped,'session-integration-paused');assert.equal(idles,2)
 }finally{await worker.closeAndWait();rmSync(dir,{recursive:true,force:true})}
})

test('dev.9 main model slot never holds incoming DM buffer chain; close waits for actual extraction',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'fish-main-nonblocking-'));let release,started,done=false
 const begun=new Promise(r=>started=r),wait=new Promise(r=>release=r)
 const worker=createPrivateConversationExperiences({dataDir:dir,now:()=>1_800_000_000_000,getAccountTag:()=>A,
  invokeModel:async()=>'{"experiences":[]}',recordEvents:async()=>({admitted:true}),onIdle:async()=>{started();await wait;return {ok:true,empty:true,admitted:0}},logger:{warn(){},info(){}}})
 try{
  const extraction=worker.tick();await begun
  const observed=await worker.observe({uid:'123',role:'owner',eventId:'while-model',text:'在主会话整理期间收到的真实新消息'});assert.equal(observed.ok,true)
  assert.equal(worker.status().pendingMessages,1);assert.equal((await worker.tick()).skipped,'main-session-extraction-in-flight')
  const close=worker.closeAndWait().then(()=>done=true);await new Promise(r=>setImmediate(r));assert.equal(done,false)
  release();await extraction;await close;assert.equal(done,true)
 }finally{release?.();await worker.closeAndWait();rmSync(dir,{recursive:true,force:true})}
})


test('dev.9 independent owner-memory slot does not inspect or process the DM store and shares the original worker lifetime',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'fish-independent-main-'));let local='scope-1',epoch=0,tag='',calls=0,release,started
 const begun=new Promise(r=>started=r),wait=new Promise(r=>release=r)
 const worker=createPrivateConversationExperiences({dataDir:dir,getAccountTag:()=>tag,getAccountEpoch:()=>epoch,
  getSessionIntegration:()=>({mode:'memory-foundation',revision:1}),getIndependentMainSessionScope:()=>local,
  invokeModel:()=>assert.fail('DM model forbidden'),recordEvents:()=>assert.fail('DM commit forbidden'),onIdle:()=>assert.fail('platform slot forbidden'),
  onIndependentIdle:async current=>{calls++;assert.equal(current(),true);started();await wait;assert.equal(current(),false);return {ok:false,reason:'source-changed'}},logger:{warn(){},info(){}}})
 try{
  // A corrupt DM buffer must not even be read by an independent Session job.
  mkdirSync(dirname(worker.file),{recursive:true});writeFileSync(worker.file,'not-json')
  const running=worker.tick();await begun
  assert.equal((await worker.tick()).skipped,'main-session-extraction-in-flight');assert.equal(calls,1)
  epoch++;local='scope-2';let closed=false;const stopping=worker.closeAndWait().then(()=>closed=true)
  await new Promise(r=>setImmediate(r));assert.equal(closed,false);release()
  assert.equal((await running).mainSession.skipped,'session-integration-paused');await stopping;assert.equal(closed,true)
  assert.equal((await worker.tick()).skipped,'session-integration-paused');assert.equal(calls,1);assert.equal(readFileSync(worker.file,'utf8'),'not-json')
 }finally{release?.();await worker.closeAndWait();rmSync(dir,{recursive:true,force:true})}
})

test('dev.9 missing independent readiness leaves the original automatic worker paused',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'fish-independent-disabled-'));let key=null,calls=0
 const worker=createPrivateConversationExperiences({dataDir:dir,getAccountTag:()=>'',getSessionIntegration:()=>({mode:'memory-foundation',revision:1}),
  getIndependentMainSessionScope:()=>key,onIndependentIdle:async()=>{calls++;return {ok:true,empty:true,admitted:0}},
  invokeModel:()=>assert.fail('DM model forbidden'),recordEvents:()=>assert.fail('DM commit forbidden'),logger:{warn(){},info(){}}})
 try{assert.equal((await worker.tick()).skipped,'session-integration-paused');assert.equal(calls,0);key='ready';assert.equal((await worker.tick()).mainSession.empty,true);assert.equal(calls,1)}
 finally{await worker.closeAndWait();rmSync(dir,{recursive:true,force:true})}
})


test('dev.9 independent owner memory is selected even if legacy mode projection is autonomous while the platform is not ready',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'fish-independent-unready-platform-'));let calls=0
 const worker=createPrivateConversationExperiences({dataDir:dir,getAccountTag:()=>'',getSessionIntegration:()=>({mode:'autonomous-life',revision:1}),getIndependentMainSessionScope:()=> 'verified-local',onIndependentIdle:async()=>{calls++;return {ok:true,empty:true}},runAutomatic:()=>assert.fail('platform dispatch forbidden'),invokeModel:()=>assert.fail('DM model forbidden'),recordEvents:()=>assert.fail('DM commit forbidden'),logger:{warn(){},info(){}}})
 try{assert.equal((await worker.tick()).mainSession.empty,true);assert.equal(calls,1)}finally{await worker.closeAndWait();rmSync(dir,{recursive:true,force:true})}
})

test('dev.9 mixed valid and invalid private proposals retain the whole source segment without partial admission',async()=>{
 const s=setup({answer:({prompt})=>{const parsed=JSON.parse(replyFor(prompt));parsed.experiences.push({...parsed.experiences[0],evidence:['foreign']});return JSON.stringify(parsed)}})
 try{await s.worker.observe({uid:'123',eventId:'one',text:'游戏角色很有趣'});await s.worker.observe({uid:'123',direction:'outgoing',eventId:'two',text:'我也喜欢这个角色'});await s.worker.markSettled({uid:'123'});assert.equal((await s.worker.tick()).reason,'retry-pending');assert.equal(s.events.length,0);assert.equal(s.worker.status().pendingMessages,2)}finally{s.dispose()}
})

test('dev.9 DM admission carries live claim guard into the outbox writer',async()=>{
 let s; s=setup({answer:({prompt})=>replyFor(prompt),record:async(_rows,opts)=>{assert.equal(opts.isCurrent(),true);s.scope(B);assert.equal(opts.isCurrent(),false);return {ok:false,admitted:false}}})
 try{await s.worker.observe({uid:'123',eventId:'one',text:'游戏角色很有趣'});await s.worker.observe({uid:'123',direction:'outgoing',eventId:'two',text:'我也喜欢这个角色'});await s.worker.markSettled({uid:'123'});assert.equal((await s.worker.tick()).reason,'retry-pending');s.scope(A);assert.equal(s.worker.status().pendingMessages,2)}finally{s.dispose()}
})

test('owner history review is owner-only; duplicate proof must be valid and still live before clearing a DM segment',async()=>{
 for(const scenario of ['valid','stale','wrong-quote','friend','wrong-uid']){
  const candidate={id:'e-0123456789abcdef01',memoryKind:'experience',summary:'我和主人交流了星空观测的实际方法。',source:'owner-session',at:1799999000000};let lookups=0
  const s=setup({getConfig:()=>({mainSessionMemoryEnabled:true,dmOwnerUid:'123'}),lookupPriorOwner:({ids})=>{lookups++;return ids&&scenario==='stale'?[]:[candidate]},answer:({prompt})=>{
   if(['friend','wrong-uid'].includes(scenario)){assert.doesNotMatch(prompt,/<prior_owner_experiences>/);return replyFor(prompt,{kind:'reported'})}
   assert.match(prompt,/<prior_owner_experiences>/);const turns=JSON.parse(prompt.match(/<conversation_data>(\[.*?\])<\/conversation_data>/s)[1]);return JSON.stringify({experiences:[{kind:'reported',text:'主人提到星空观测的实际方法。',evidence:[turns[0].id],duplicate_of:candidate.id,duplicate_basis:{owner_id:turns[0].id,current_text:scenario==='wrong-quote'?'不存在的消息内容片段':'今天交流了星空观测的实际方法',stored_text:'主人交流了星空观测的实际方法'}}]})
  }})
  const uid=scenario==='wrong-uid'?'456':'123',role=scenario==='friend'?'friend':'owner'
  try{await s.worker.observe({uid,role,eventId:'one',text:'今天交流了星空观测的实际方法'});await s.worker.markSettled({uid,role});const r=await s.worker.tick()
   if(scenario==='valid'){assert.equal(r.ok,true);assert.equal(s.worker.status().duplicateExperiences,1);assert.equal(s.worker.status().emptySummaries,0);assert.equal(s.events.length,0);assert.equal(s.worker.status().pendingMessages,0)}
   else if(['friend','wrong-uid'].includes(scenario)){assert.equal(lookups,0);assert.equal(r.created,1)}
   else{assert.equal(r.reason,'retry-pending');assert.equal(s.worker.status().pendingMessages,1);assert.equal(s.events.length,0)}
  }finally{s.dispose()}
 }
})


test('物理私信回执跨投影及角色去重，不按正文猜测其他消息',async()=>{
 const s=setup();try{
  const row={uid:'123',role:'friend',direction:'outgoing',eventId:'ordinary:1',receiptId:'9007199254740993123',text:'这是真实发出的消息'}
  assert.equal((await s.worker.observe(row)).ok,true)
  assert.equal((await s.worker.observe({...row,role:'owner',eventId:'owner:2'})).duplicate,true)
  assert.equal((await s.worker.observe({...row,eventId:'ordinary:2',receiptId:'9007199254740993124'})).ok,true)
  assert.equal((await s.worker.observe({...row,uid:'456'})).ok,true)
  assert.equal(s.worker.status().pendingMessages,3)
  s.scope(B);assert.equal((await s.worker.observe(row)).duplicate,undefined)
  assert.equal(s.worker.status().pendingMessages,1)
  s.scope(A);assert.equal((await s.worker.observe({...row,eventId:'later'})).duplicate,true)
 }finally{s.dispose()}
})

test('已批准方案 A：重启只核验原批次，缺失回执不重新提炼，原文仍按原期限过期',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'fish-private-proof-'))
 let clock=1_800_000_000_000, calls=0,writes=0,proof=false,request
 const options={dataDir:dir,now:()=>clock,getAccountTag:()=>A,getConfig:()=>({mainSessionMemoryEnabled:true}),logger:{warn:()=>{}},
  invokeModel:async prompt=>{calls++;return replyFor(prompt,{kind:'reported',text:'对方在本次交流中提到了关于绘画的个人兴趣。'})},
  recordEvents:async()=>{writes++;throw Error('uncertain')},confirmPrivateBatch:async r=>{request=r;return proof}}
 try{
  let w=createPrivateConversationExperiences(options)
  await w.observe({uid:'123',eventId:'x',text:'我最近喜欢画画'})
  await w.markSettled({uid:'123'})
  assert.equal((await w.tick()).reason,'retry-pending')
  const intent=JSON.parse(readFileSync(w.file,'utf8')).rows[0].submission
  assert.match(intent.id,/^[a-f0-9]{32}$/)
  w=createPrivateConversationExperiences(options);clock+=6*60_000
  assert.equal((await w.tick()).reason,'receipt-pending');assert.equal(request.id,intent.id)
  assert.equal(calls,1);assert.equal(writes,1)
  proof=true;clock+=20*60_000
  assert.equal((await w.tick()).created,1);assert.equal(w.status().pendingMessages,0)
  assert.equal(calls,1);assert.equal(writes,1)
  proof=false;await w.observe({uid:'123',eventId:'y',text:'我最近喜欢画画'});await w.markSettled({uid:'123'});await w.tick()
  clock+=49*60*60_000;await w.tick();assert.equal(w.status().pendingMessages,0);assert.equal(calls,2);assert.equal(writes,2)
 }finally{rmSync(dir,{recursive:true,force:true})}
})

test('真实子进程在原批次接纳后退出：待补偿和已完成均只核验原回执',async()=>{
 for(const blocked of [true,false]){
  const dir=mkdtempSync(join(tmpdir(),'fish-private-crash-')),t=1_800_000_000_000
  try{
   const code=`import {createPrivateConversationExperiences} from ${JSON.stringify(new URL('../lib/private-conversation-experiences.mjs',import.meta.url).href)};
import {createLifeMemoryCoordinator} from ${JSON.stringify(new URL('../lib/life-memory-coordinator.mjs',import.meta.url).href)};
const deps={dataDir:${JSON.stringify(dir)},getAccountTag:()=>${JSON.stringify(A)},now:()=>${t},logger:{warn(){}}};
const c=createLifeMemoryCoordinator({...deps,memoryGateway:{recordEvents(){return {ok:!${blocked}}}},lifeReflection:{addEvents(){return {ok:true}}}});
const w=createPrivateConversationExperiences({...deps,invokeModel:async p=>JSON.stringify({experiences:[{kind:'reported',text:'对方在本次交流中提到了关于绘画的个人兴趣。',evidence:JSON.parse(p.match(/<conversation_data>(\\[.*?\\])<\\/conversation_data>/s)[1]).map(x=>x.id)}]}),confirmPrivateBatch:r=>c.confirmPrivateBatch(r),recordEvents:async(e,o)=>{const r=await c.recordEvents(e,o);if(r.admitted)process.exit(73);throw Error('not admitted')}});
await w.observe({uid:'123',eventId:'x',text:'我最近喜欢画画'});await w.markSettled({uid:'123'});console.error(await w.tick());`
   const child=spawnSync(process.execPath,['--input-type=module','-e',code],{encoding:'utf8',timeout:15000});assert.equal(child.status,73,child.stderr)
   const deps={dataDir:dir,getAccountTag:()=>A,now:()=>t+6*60_000,logger:{warn(){}}}
   const c=createLifeMemoryCoordinator({...deps,memoryGateway:{recordEvents(){assert.fail('no write')}},lifeReflection:{addEvents(){assert.fail('no reflection')}}})
   const w=createPrivateConversationExperiences({...deps,invokeModel:async()=>assert.fail('no model'),recordEvents:async()=>assert.fail('no replay'),confirmPrivateBatch:r=>c.confirmPrivateBatch(r)})
   await w.observe({uid:'123',eventId:'new',text:'今天有新的画作'})
   assert.equal((await w.tick()).created,1);assert.equal(w.status().pendingMessages,1)
  }finally{rmSync(dir,{recursive:true,force:true})}
 }
})
