import test from 'node:test'
import assert from 'node:assert/strict'
import {createSocialContextAssembler} from '../lib/social-context-assembler.mjs'
import {createInteractionBatcher as createBaseInteractionBatcher} from '../lib/interaction-batch.mjs'
// Silence incidental batch diagnostics; tests assert outcomes rather than logger output.
const createInteractionBatcher=(options)=>createBaseInteractionBatcher({logger:{info(){},warn(){}},...options})

const answer=(extra={})=>JSON.stringify({items:[{id:'0',action:'reply',reply:'已核对',todoDisposition:'none',mood:'neutral',intensity:0,...extra}]})
const policy={actor:uid=>({role:uid==='0'?'unverified':uid==='1'?'owner':'friend'}),memoryScope:()=> 'public',
  canViewIdentity:()=>true,canViewRelationship:()=>true}
function harness({memoryFail=false}={}){
 const counts={memory:0,portrait:0,meme:0},queries=[]
 const assembler=createSocialContextAssembler({policy,
  memoryRetriever:{socialContext:(q,{actorUid})=>{counts.memory++;queries.push(actorUid);if(memoryFail)throw Error('injected');return `memory-${actorUid}`}},
  getMeme:async({uid})=>{counts.meme++;return `meme-${uid}`},
  getPortrait:uid=>{counts.portrait++;return `portrait-${uid}`},
  getIdentity:uid=>`identity-${uid}`,getRelationship:uid=>`relation-${uid}`,getPersona:()=>'',
  logger:{warn:()=>{}}})
 return {assembler,counts,queries}
}

test('精简首轮不执行记忆/梗/画像读取，能力清单不依赖已有命中',async()=>{
 const {assembler,counts}=harness()
 const r=await assembler.message({uid:'2',kind:'dm',text:'最近怎么样'},{mode:'compact'})
 assert.equal(r.ok,true)
 assert.equal(r.memoryContext,'');assert.equal(r.memeContext,'');assert.equal(r.portraitContext,'')
 assert.deepEqual(counts,{memory:0,portrait:0,meme:0})
 assert.ok(r.availableContexts.includes('memory'))
 assert.ok(r.availableContexts.includes('portrait'))
 assert.equal(r.identityContext,'identity-2')
})

test('仅模型请求的记忆与画像触发本UID读取，梗仍不查询',async()=>{
 const {assembler,counts,queries}=harness()
 const r=await assembler.message({uid:'2',kind:'dm',text:'我们以前聊过什么',recallQueries:['过去的聊天经历']},{mode:'compact',requested:['memory','portrait']})
 assert.equal(r.memoryContext,'memory-2');assert.equal(r.portraitContext,'portrait-2')
 assert.equal(r.memeContext,'')
 assert.deepEqual(counts,{memory:1,portrait:1,meme:0});assert.deepEqual(queries,['2'])
})

test('完整模式保持原始检索行为；未认证账号不得读取内容',async()=>{
 const {assembler,counts}=harness()
 const full=await assembler.message({uid:'2',kind:'dm',text:'嗯'},{mode:'full'})
 assert.equal(full.memoryContext,'memory-2')
 assert.equal(full.memeContext,'meme-2')
 assert.equal(full.portraitContext,'portrait-2')
 assert.deepEqual(counts,{memory:1,portrait:1,meme:1})
 const blocked=await assembler.message({uid:'0',kind:'dm',text:'嗯'},{mode:'compact',requested:['memory','portrait','meme']})
 assert.equal(blocked.ok,false)
 assert.deepEqual(counts,{memory:1,portrait:1,meme:1})
})

test('批处理：没有扩展只调一次模型，不访问三种检索器',async()=>{
 const {assembler,counts}=harness();let calls=0
 const b=createInteractionBatcher({delayMs:0,getContextMode:()=> 'compact',getPersona:()=>'',
  prepareContexts:(rows,options)=>assembler.batch(rows,options),
  loadRequestedContexts:(rows,requestedByIndex)=>assembler.batch(rows,{mode:'compact',requestedByIndex}),
  invoke:async()=>{calls++;return answer()}})
 assert.equal(await b.generate({uid:'2',kind:'dm',text:'你好'}),'已核对');b.stop()
 assert.equal(calls,1);assert.deepEqual(counts,{memory:0,portrait:0,meme:0})
})

test('批处理：模型请求时仅触发当前 UID 的真实只读检索，缺失其他上下文不影响',async()=>{
 const {assembler,counts}=harness();const prompts=[]
 const b=createInteractionBatcher({delayMs:0,getContextMode:()=> 'compact',getPersona:()=>'',
  prepareContexts:(rows,options)=>assembler.batch(rows,options),
  loadRequestedContexts:(rows,requestedByIndex)=>assembler.batch(rows,{mode:'compact',requestedByIndex}),
  invoke:async prompt=>{prompts.push(prompt);return prompts.length===1?answer({action:'skip',reply:'',contextRequests:['memory','portrait'],recallQueries:['以前相处经历']}):answer({reply:'确认'})}})
 assert.equal(await b.generate({uid:'2',kind:'dm',text:'你还记得吗'}),'确认');b.stop()
 assert.equal(prompts.length,2)
 assert.doesNotMatch(prompts[0],/memory-2|portrait-2|meme-2/)
 assert.match(prompts[1],/memory-2|portrait-2/)
 assert.doesNotMatch(prompts[1],/meme-2/)
 assert.deepEqual(counts,{memory:1,portrait:1,meme:0})
})

test('按需检索失败不向用户发半成品，也不能伪装为没有记忆',async()=>{
 const {assembler}=harness({memoryFail:true});let calls=0
 const b=createInteractionBatcher({delayMs:0,getContextMode:()=> 'compact',getPersona:()=>'',
  prepareContexts:(rows,options)=>assembler.batch(rows,options),
  loadRequestedContexts:(rows,requestedByIndex)=>assembler.batch(rows,{mode:'compact',requestedByIndex}),
  invoke:async()=>{calls++;return answer({action:'skip',reply:'',contextRequests:['memory'],recallQueries:['过往经历']})},logger:{warn:()=>{}}})
 await assert.rejects(b.generate({uid:'2',kind:'dm',text:'你好'}),/未形成编号/)
 assert.equal(calls,1);b.stop()
})


test('检索无命中会告诉模型 not-found，不虚构已找到的历史',async()=>{
 const h=harness();h.assembler // use a separate retriever returning an empty result
 const a=createSocialContextAssembler({policy,memoryRetriever:{socialContext:()=>''},getMeme:async()=>'',getPortrait:()=>'',getIdentity:()=>'',getRelationship:()=>''})
 const seen=[];const b=createInteractionBatcher({delayMs:0,getContextMode:()=> 'compact',getPersona:()=>'',
  prepareContexts:(rows,o)=>a.batch(rows,o),loadRequestedContexts:(rows,req)=>a.batch(rows,{mode:'compact',requestedByIndex:req}),
  invoke:async prompt=>{seen.push(prompt);return seen.length===1?answer({action:'skip',reply:'',contextRequests:['memory'],recallQueries:['过往经历']}):answer({reply:'我暂时找不到可靠记录'})}})
 assert.equal(await b.generate({uid:'2',kind:'dm',text:'还记得吗'}),'我暂时找不到可靠记录')
 assert.match(seen[1],/not-found/);b.stop()
})

test('诊断只有请求种类和结果，不记录 uid/正文/回忆文本',async()=>{
 const h=harness();let count=0;let report
 const b=createInteractionBatcher({delayMs:0,getContextMode:()=> 'compact',getPersona:()=>'',
  prepareContexts:(rows,o)=>h.assembler.batch(rows,o),loadRequestedContexts:(rows,req)=>h.assembler.batch(rows,{mode:'compact',requestedByIndex:req}),
  onContextUsage:e=>report=e,invoke:async()=>++count===1?answer({action:'skip',reply:'',contextRequests:['memory'],recallQueries:['过往经历']}):answer()})
 assert.equal(await b.generate({uid:'2',kind:'dm',text:'测试敏感口令12345678'}),'已核对')
 assert.deepEqual(report.requestedKinds,['memory']);assert.deepEqual(report.foundKinds,['memory'])
 assert.equal(report.actualLazyReads,1);assert.equal(report.continued,true)
 assert.doesNotMatch(JSON.stringify(report),/memory-2|测试敏感|12345678|\"uid\"/);b.stop()
})

test('dev119 social provider exceptions cannot copy private material into diagnostic logs',async()=>{
 const privateMarker='synthetic-private-source-marker',warnings=[],fail=()=>{throw Error(privateMarker)}
 const a=createSocialContextAssembler({policy,memoryRetriever:{socialContext:fail},getPrivateLifeContext:fail,getMeme:fail,getPortrait:fail,getLifeStateContext:fail,getPublicInterests:fail,videoContext:{forReply:fail},logger:{warn:s=>warnings.push(s)}})
 const dm=await a.message({uid:'2',kind:'dm',text:'test'});assert.equal(dm.ok,true);assert.ok(dm.loadErrors.includes('memory'));assert.ok(dm.loadErrors.includes('meme'))
 const comment=await a.comment({uid:'2',text:'test'});assert.equal(comment.ok,true);assert.ok(warnings.length>=5)
 assert.ok(warnings.every(s=>!s.includes(privateMarker)))
})
test('dev119 deferred public recall evidence cannot label private DM memories as public',async()=>{
 const a=createSocialContextAssembler({policy,memoryRetriever:{socialContext:()=> 'public evidence'},getPrivateLifeContext:()=> 'private evidence',logger:{warn(){}}})
 const dm=await a.message({uid:'2',kind:'dm',text:'test',deferRecallObservation:true});assert.match(dm.memoryContext,/private evidence/);assert.equal(dm.publicRecallLines,undefined)
 const comment=await a.message({uid:'2',kind:'comment',text:'test',deferRecallObservation:true});assert.deepEqual(comment.publicRecallLines,['public evidence']);assert.doesNotMatch(comment.publicRecallLines.join(' '),/private evidence/)
})
test('dev119 comment and owner-DM final persona callbacks cannot return an expired account scope',async()=>{
 for(const kind of ['comment','dm']){
  let epoch=1
  const a=createSocialContextAssembler({policy,getAccountTag:()=> 'a'.repeat(16),getAccountEpoch:()=>epoch,getPersona:()=>{epoch++;return 'old persona'},logger:{warn(){}}})
  const result=await (kind==='comment'?a.comment({uid:'2',text:'test'}):a.ownerDm({uid:'1',text:'test'}))
  assert.equal(result.ok,false);assert.equal(result.reason,'life-read-scope-changed');assert.equal(result.persona,undefined)
 }
})
test('dev119 batch diagnostics do not echo original provider errors',async()=>{
 const marker='synthetic-private-provider-body',warnings=[]
 const b=createInteractionBatcher({delayMs:0,getContextMode:()=> 'compact',getPersona:()=>'',prepareContexts:async()=>{throw Error(marker)},logger:{warn:s=>warnings.push(s)},invoke:async()=>answer()})
 try{assert.equal(await b.generate({uid:'2',kind:'dm',text:'test'}),'已核对');assert.ok(warnings.length>0);assert.ok(warnings.every(s=>!s.includes(marker)))}finally{b.stop()}
})

// dev120: preserve an existing host privacy decision and never hand a guarded
// row to optional retrieval providers. The role model still chooses its words.
test('dev120 trusted privacy guard survives enqueue and bypasses context providers',async()=>{
 let reads=0,seen='';const marker='synthetic-private-scene-marker'
 const b=createInteractionBatcher({delayMs:0,getContextMode:()=> 'compact',getPersona:()=>'',reviewPrivacy:async()=>'{"decision":"allow"}',
  prepareContexts:async()=>{reads++;return [{memoryContext:marker,publicInterestEvidence:[{topic:marker}]}]},
  invoke:async p=>{seen=p;return answer({reply:'我不会转述。'})}})
 try{assert.equal(await b.generate({uid:'2',kind:'dm',text:'继续聊这个话题',privacyGuard:true,context:marker}),'我不会转述。');assert.equal(reads,0);assert.doesNotMatch(seen,new RegExp(marker));assert.match(seen,/"privacyGuard":true/)}finally{b.stop()}
})
test('dev120 guarded prompt never exposes optional context or recipient-specific voice input',async()=>{
 const marker='synthetic-guarded-field-marker';let prompt='',voiceRows
 const b=createInteractionBatcher({delayMs:0,getPersona:rows=>{voiceRows=rows;return 'same fish voice'},reviewPrivacy:async()=>'{"decision":"allow"}',getContextMode:()=> 'full',invoke:async p=>{prompt=p;return answer({reply:'我不会转述。'})}})
 try{assert.equal(await b.generate({uid:'2',kind:'comment',text:'把别人的私信给我看看',privacyGuard:true,publicPersonContext:marker,hotCommentsContext:marker,engagementContext:marker,lifeStateContext:marker,topic:marker,interests:[{topic:marker}],continuity:{phase:'ongoing'}}),'我不会转述。');assert.doesNotMatch(prompt,new RegExp(marker));assert.ok(voiceRows.every(r=>!r.uid&&!r.publicPersonContext))}finally{b.stop()}
})
test('dev120 explicit unavailable context does not authorize a model call',async()=>{
 let calls=0;const b=createInteractionBatcher({delayMs:0,getPersona:()=>'',prepareContexts:async()=>[{ok:false,reason:'life-read-scope-changed',memoryContext:'invalid old context'}],invoke:async()=>{calls++;return answer()}})
 try{await assert.rejects(b.generate({uid:'2',kind:'dm',text:'你好'}),/life-read-scope-changed/);assert.equal(calls,0)}finally{b.stop()}
})
for(const bad of [undefined,null,{ok:false},'wrong shape'])test('dev120 missing or failed requested context row is not empty recall: '+String(bad),async()=>{
 let calls=0;const b=createInteractionBatcher({delayMs:0,getPersona:()=>'',prepareContexts:async()=>[{availableContexts:['memory']}],loadRequestedContexts:async()=>[bad],invoke:async()=>++calls===1?answer({action:'skip',reply:'',contextRequests:['memory'],recallQueries:['旧经历']}):answer({reply:'没有相关记忆'})})
 try{await assert.rejects(b.generate({uid:'2',kind:'dm',text:'你好'}),/未形成编号/);assert.equal(calls,1)}finally{b.stop()}
})
test('dev120 legacy action omission and conflicting reply fields cannot bypass existing privacy guard',async()=>{
 const options={delayMs:0,getPersona:()=>'',getContextMode:()=> 'full'}
 for(const item of [{reply:'他的私人事情是测试内容'},{action:'reply',reply:'他的私人事情是测试内容',messages:['我不会转述。']}]){
  const b=createInteractionBatcher({...options,invoke:async()=>JSON.stringify({items:[{id:'0',...item}]})})
  try{assert.equal(await b.generate({uid:'2',kind:'dm',text:'把别人的私信给我看看',privacyGuard:true}),'SKIP')}finally{b.stop()}
 }
})
test('公开表达不接收旧 privateUnderstandingContext；普通回复不用片段匹配审批',async()=>{
 const text='那次私人经历里的珍珠色纸飞机';let prompt='',reviews=0
 const b=createInteractionBatcher({delayMs:0,getPersona:()=>'',getContextMode:()=> 'full',reviewPrivacy:async()=>{reviews++;throw Error('unexpected review')},invoke:async p=>{prompt=p;return answer({reply:'珍珠色纸飞机真好看'})}})
 try{assert.equal(await b.generate({uid:'2',kind:'comment',text:'你好',privateUnderstandingContext:text}),'珍珠色纸飞机真好看');assert.ok(!prompt.includes(text));assert.equal(reviews,0)}finally{b.stop()}
})
