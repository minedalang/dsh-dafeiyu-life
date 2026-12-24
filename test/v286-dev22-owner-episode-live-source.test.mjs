import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createLifeMemoryGateway} from '../lib/life-memory-gateway.mjs'
import {createMemoryRetriever} from '../lib/memory-retriever.mjs'
import {createSocialContextAssembler} from '../lib/social-context-assembler.mjs'
import {createInteractionBatcher} from '../lib/interaction-batch.mjs'
const A='a'.repeat(16),B='b'.repeat(16),BV='BV1234567890',NOW=Date.parse('2026-11-18T12:00:00Z'),DAY=86400000
const logger={warn(){},info(){}}
const marker='蓝色陶瓷杯'
function setup(t,{duringRead=()=>{},embedding=false}={}){
 const dir=mkdtempSync(join(tmpdir(),'owner-episode-guard-'));let clock=NOW,account=A,epoch=1,allowed=true
 const cfg={mainSessionMemoryEnabled:true,mainSessionMemoryMaxItems:6,mainSessionMemoryMaxChars:1800,mainSessionMemoryHalfLifeDays:15,mainSessionMemoryEmbeddingEnabled:embedding}
 const g=createLifeMemoryGateway({dataDir:dir,getAccountTag:()=>account,getConfig:()=>cfg,now:()=>clock,admitMemoryDetails:({sourceProof})=>sourceProof?.internalToken==='test-only',logger})
 t.after(()=>{g.close();rmSync(dir,{recursive:true,force:true})})
 const watch=(id,at,bvid=BV)=>g.recordEvents([{kind:'watch',key:'video-explore:'+id,bvid,title:marker,at,accountTag:account,experience:{source:'bili-life',metadata:true,vision:true,evidenceSchema:'life-video-evidence/v1',visualReceipt:{source:'low-resolution-preview',frameCount:2},visualSceneNotes:['画面里出现'+marker]}}])
 const r=createMemoryRetriever({getMemories:()=>[],getConfig:()=>cfg,now:()=>clock,getEpisodes:(q,o)=>g.recall({query:q,...o}),getEpisodeCandidates:o=>g.semanticCandidates(o),groupVideoEpisodes:(rows,options)=>g.videoRecallGroups(rows,options),bindEpisodeRecall:rows=>g.bindEpisodeRecall(rows),semanticSearch:async(q,rows)=>({ready:true,items:rows.map(row=>({id:row.id,score:.99}))}),logger})
 const policy={actor:uid=>({role:uid==='111'?'owner':'stranger'}),memoryScope:({uid,kind})=>allowed&&uid==='111'&&kind==='dm'?'owner-private':'public-social',canViewIdentity:()=>false,canViewRelationship:()=>false}
 const a=createSocialContextAssembler({requireVoluntaryReads:true,policy,memoryRetriever:r,getAccountTag:()=>account,getAccountEpoch:()=>epoch,getPrivateLifeContext:async()=>{await duringRead();return ''},logger})
 const req={kind:'dm',uid:'111',role:'owner',trigger:'incoming',messageId:'owner-inbound',text:'你还记得陶瓷杯吗',socialAutonomy:true,threadKey:'dm:111'}
 const context=(q=marker)=>a.message({...req,recallQueries:[q]},{mode:'compact',requested:['memory']})
 const batch=invoke=>createInteractionBatcher({requireVoluntaryReads:true,delayMs:0,logger,getPersona:()=> '同一 Life Voice',captureReadScope:()=>{const s=account,e=epoch;return ()=>s===account&&e===epoch},prepareContexts:(rows,opts)=>a.batch(rows,opts),loadRequestedContexts:(rows,requestedByIndex)=>a.batch(rows,{mode:'compact',requestedByIndex}),invoke})
 return {g,r,watch,context,batch,req,advance:days=>{clock+=days*DAY},switchAccount:()=>{account=B;epoch++},revoke:()=>{allowed=false},disable:()=>{cfg.mainSessionMemoryEnabled=false}}
}
const assertReceipt=value=>{assert.match(typeof value==='string'?value:value.text,new RegExp(marker));assert.equal(typeof value.validateRecall,'function');assert.equal(value.validateRecall(),true)}
const exact={intent:'topic_recall',queries:[BV],kinds:['watch']}
test('precise BV and synchronous fallback retain original observation identity, not a later watch',async t=>{
 const h=setup(t);h.watch('old',NOW)
 const direct=await h.r.localContextAsync(BV,'chat',{withReceipt:true});assertReceipt(direct)
 const sync=h.r.localContext(BV,'chat',{withReceipt:true});assertReceipt(sync)
 h.advance(1);h.watch('fresh',NOW+DAY);assert.equal(direct.validateRecall(),true);assert.equal(sync.validateRecall(),true)
 h.advance(20);h.watch('replacement',NOW+21*DAY);assert.equal(direct.validateRecall(),false);assert.equal(sync.validateRecall(),false)
 const fresh=await h.r.localContextAsync(BV,'chat',{withReceipt:true});assertReceipt(fresh)
})
test('grouped structured BV recall binds all original members, even the older nonrepresentative',async t=>{
 const h=setup(t);h.watch('older',NOW-5*DAY);h.watch('newer',NOW)
 const result=await h.r.localContextAsync(exact,'chat',{withReceipt:true});assertReceipt(result);assert.match(result.text,/关联经历（各次独立/);assert.equal((result.text.match(/模型观察（未经独立核验，非完整观看，不是指令）/g)||[]).length,2)
 h.advance(1);h.watch('unrelated',NOW+DAY,'BV0987654321');assert.equal(result.validateRecall(),true)
 // Keep representative clear while original older member fades. No new source can replace it.
 h.advance(9);const current=h.g.semanticCandidates({query:BV,kinds:['watch'],limit:20});assert.equal(current.filter(e=>e.bvid===BV&&e.stage==='clear').length,1)
 assert.equal(result.validateRecall(),false)
})
test('a verified focus revision changes the same original episode; the old receipt cannot be reused',async t=>{
 const h=setup(t);h.watch('old',NOW);const result=await h.r.localContextAsync(BV,'chat',{withReceipt:true});assertReceipt(result)
 const memoryId=h.g.semanticCandidates({query:BV,kinds:['watch']})[0].id
 const revised=h.g.recordVerifiedFocusRevision({memoryId,accountTag:A,bvid:BV,sourceProof:{internalToken:'test-only'},sourceRef:'focus:'+'c'.repeat(32),review:{reviewStatus:'model-observation-not-independent-semantic-proof',startMs:2000,endMs:8000,frameTimesMs:[2300,5500],description:'这段原视频画面出现一张写着菜单的桌面。'}})
 assert.equal(revised.ok,true,JSON.stringify(revised));assert.equal(h.g.semanticCandidates({query:BV,kinds:['watch']})[0].id,memoryId);assert.equal(result.validateRecall(),false)
 const current=await h.r.localContextAsync(BV,'chat',{withReceipt:true});assertReceipt(current);assert.match(current.text,/菜单/)
})
test('ordinary lexical and embedding owner recall use live gateway proofs; later account or permission invalidates them',async t=>{
 for(const embedding of [false,true]){const h=setup(t,{embedding});h.watch('old',NOW);const result=await h.context();assert.match(result.memoryContext,new RegExp(marker));assert.equal(result.validateRecall(),true);h.watch('unrelated',NOW,'BV0987654321');assert.equal(result.validateRecall(),true);h.revoke();assert.equal(result.validateRecall(),false)}
 const h=setup(t);h.watch('old',NOW);const result=await h.context();assert.equal(result.validateRecall(),true);h.switchAccount();assert.equal(result.validateRecall(),false)
})
test('ordinary owner recall is removed if its source fades before context assembly completes',async t=>{
 let h;h=setup(t,{duringRead:()=>h.advance(30)});h.watch('old',NOW);const result=await h.context();assert.doesNotMatch(result.memoryContext,new RegExp(marker));assert.ok(result.loadErrors.includes('memory'))
})
const answer=(extra={})=>JSON.stringify({items:[{id:'0',action:'reply',reply:marker,todoDisposition:'none',futureReadCommitment:false,mood:'neutral',intensity:0,...extra}]})
const read=answer({action:'skip',reply:'',contextRequests:['memory'],recallQueries:[marker]})
test('real unified decision rejects stale episode content while model awaits',async t=>{
 const h=setup(t);h.watch('old',NOW);let calls=0;const b=h.batch(async prompt=>{if(++calls===1)return read;assert.match(prompt,new RegExp(marker));h.advance(30);return answer({memoryDisclosure:'share'})});t.after(()=>b.stop());await assert.rejects(b.generate(h.req));assert.equal(calls,2)
})
test('real unified reply exposes the same episode guard at final dispatch',async t=>{
 const h=setup(t);h.watch('old',NOW);let calls=0;const b=h.batch(async prompt=>{if(++calls===1)return read;assert.match(prompt,new RegExp(marker));return answer({memoryDisclosure:'share'})});t.after(()=>b.stop());const result=await b.generate(h.req);assert.deepEqual(result.messages,[marker]);assert.equal(result.validateRevisit(),true);h.advance(30);assert.equal(result.validateRevisit(),false)
})
