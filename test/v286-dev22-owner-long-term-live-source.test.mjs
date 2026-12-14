import test from 'node:test'
import assert from 'node:assert/strict'
import {createMemoryRetriever} from '../lib/memory-retriever.mjs'
import {createSocialContextAssembler} from '../lib/social-context-assembler.mjs'
import {createInteractionBatcher} from '../lib/interaction-batch.mjs'

const marker='主人喜欢蓝色陶瓷杯'
const request={kind:'dm',uid:'111',role:'owner',trigger:'incoming',messageId:'owner-inbound',text:'你还记得陶瓷杯吗',socialAutonomy:true,threadKey:'dm:111'}
const answer=(extra={})=>JSON.stringify({items:[{id:'0',action:'reply',reply:marker,todoDisposition:'none',futureReadCommitment:false,mood:'neutral',intensity:0,...extra}]})
const read=answer({action:'skip',reply:'',contextRequests:['memory'],recallQueries:['陶瓷杯']})
const logger={warn(){},info(){}}
function setup({duringRead=()=>{},onlyInsight=false}={}){
 let scope='a'.repeat(16),epoch=1,allowed=true,enabled=true
 let rows=onlyInsight?[]:[{id:'owner-fact',text:marker,事实键:'主人.偏好.杯子',category:'stable_profile',importance:.9,source:'main-session-ai'}]
 let insights=onlyInsight?[{id:'private-insight',text:marker,visibility:'private',subjectUid:'111'}]:[]
 const policy={actor:uid=>({role:uid==='111'?'owner':'stranger'}),memoryScope:({uid,kind})=>allowed&&uid==='111'&&kind==='dm'?'owner-private':'public-social',canViewIdentity:()=>false,canViewRelationship:()=>false}
 const retriever=createMemoryRetriever({getMemories:()=>rows,getConfig:()=>({mainSessionMemoryEnabled:enabled,mainSessionMemorySemanticEnabled:false}),getPrivateInsights:()=>insights,getPrivateInsightCandidates:()=>insights,logger})
 const assembler=createSocialContextAssembler({requireVoluntaryReads:true,policy,memoryRetriever:retriever,getAccountTag:()=>scope,getAccountEpoch:()=>epoch,getPrivateLifeContext:async()=>{await duringRead();return ''},logger})
 const batch=invoke=>createInteractionBatcher({requireVoluntaryReads:true,delayMs:0,logger,getPersona:()=> '同一 Life Voice',captureReadScope:()=>{const a=scope,e=epoch;return ()=>a===scope&&e===epoch},prepareContexts:(rows,opts)=>assembler.batch(rows,opts),loadRequestedContexts:(rows,requestedByIndex)=>assembler.batch(rows,{mode:'compact',requestedByIndex}),invoke})
 const context=()=>assembler.message({...request,recallQueries:['陶瓷杯']},{mode:'compact',requested:['memory']})
 return {retriever,context,batch,forget:()=>{rows=[];insights=[]},edit:()=>{rows=rows.map(m=>({...m,text:'主人改用玻璃杯'}))},add:()=>rows.push({id:'unrelated',text:'今天下雨',source:'main-session-ai'}),disable:()=>{enabled=false},revoke:()=>{allowed=false},switchAccount:()=>{scope='b'.repeat(16);epoch++}}
}
test('owner long-term recall binds the actual selected record, not a later substitute',async()=>{
 const h=setup();const result=await h.context();assert.match(result.memoryContext,new RegExp(marker));assert.equal(result.validateRecall(),true)
 h.add();assert.equal(result.validateRecall(),true);h.edit();assert.equal(result.validateRecall(),false)
})
test('owner recall clears text if forgotten while another context source is awaiting',async()=>{
 const h=setup({duringRead:()=>h.forget()});const result=await h.context();assert.doesNotMatch(result.memoryContext,new RegExp(marker));assert.ok(result.loadErrors.includes('memory'))
})
test('original private insight fallback is bound and existing permission changes invalidate receipts',async()=>{
 const h=setup({onlyInsight:true});const result=await h.context();assert.match(result.memoryContext,new RegExp(marker));assert.equal(result.validateRecall(),true);h.forget();assert.equal(result.validateRecall(),false)
 for(const change of ['disable','revoke','switchAccount']){const fresh=setup();const value=await fresh.context();assert.equal(value.validateRecall(),true);fresh[change]();assert.equal(value.validateRecall(),false)}
})
test('current unified interaction decision cannot return an expression using forgotten long-term memory',async t=>{
 const h=setup();let calls=0;const b=h.batch(async prompt=>{if(++calls===1)return read;assert.match(prompt,new RegExp(marker));h.forget();return answer({memoryDisclosure:'share'})});t.after(()=>b.stop())
 await assert.rejects(b.generate(request));assert.equal(calls,2)
})
test('current unified reply forwards the same recall guard to the existing dispatch boundary',async t=>{
 const h=setup();let calls=0;const b=h.batch(async prompt=>{if(++calls===1)return read;assert.match(prompt,new RegExp(marker));return answer({memoryDisclosure:'share'})});t.after(()=>b.stop())
 const result=await b.generate(request);assert.deepEqual(result.messages,[marker]);assert.equal(result.validateRevisit(),true);h.forget();assert.equal(result.validateRevisit(),false)
})
