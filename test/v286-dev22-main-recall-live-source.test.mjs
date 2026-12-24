import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,readFileSync,mkdirSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createLongTermMemory} from '../lib/long-term-memory.mjs'
import {createLifeMemoryGateway} from '../lib/life-memory-gateway.mjs'
import {createMemoryRetriever,publicVisualAssociationContext} from '../lib/memory-retriever.mjs'
import {addLifeVideoGallery,readLifeObservationFrame,listLifeVideoGallery} from '../lib/life-video-gallery.mjs'
import {prepareGeneralExperience} from '../lib/life-general-experience.mjs'
import {executeMainSessionPrivateRead} from '../lib/life-agent-read-runtime.mjs'
import {buildVideoExplorationEvent} from '../lib/video-experience.mjs'
import {attachVideoObservationReceipt,verifyEpisodeVideoVisual} from '../lib/life-episode-video-visual.mjs'
import {createHash} from 'node:crypto'
const A='a'.repeat(16),BV='BV1234567890',NOW=Date.parse('2026-11-18T12:00:00Z'),DAY=86400000,MARK='蓝色陶瓷杯'
function fixture(t,{general=false,fallback=false,detail=false,privateVisual=false,observation=false,privateFeeling=false,privateRecognition=false,invalidateRecognitionOnRead=false,sourceText=false,clusterNote=MARK}={}){
 const dir=mkdtempSync(join(tmpdir(),'main-recall-source-')),tools=new Map();let clock=NOW,recognitionLive=true,recognitionReads=0,rows=[{id:'fact-1',text:'主人喜欢'+MARK,category:'stable_profile',source:'main-session-ai',importance:.9}],afterRead=()=>{},afterReceipt=()=>{},settlements=[],emotionEnabled=true
 const config=()=>({mainSessionId:'main',mainSessionMemoryEnabled:true,mainSessionMemoryMaxItems:6,mainSessionMemoryMaxChars:1800,mainSessionMemoryHalfLifeDays:15,emotionSystemEnabled:emotionEnabled})
 const logger={warn(){},info(){}}
 const g=createLifeMemoryGateway({dataDir:dir,getAccountTag:()=>A,getConfig:config,now:()=>clock,admitMemoryDetails:()=>true,logger})
 const watch=(key,at=clock)=>g.recordEvents([{kind:'watch',key:'video-explore:'+key,bvid:BV,title:MARK,at,accountTag:A,experience:{source:privateVisual?'main-session':'bili-life',metadata:true,...(detail?{preview:true,vision:true,evidenceSchema:'life-video-evidence/v1',visualReceipt:{source:'low-resolution-preview',frameCount:2,firstAtMs:1000,lastAtMs:9000},visualSceneNotes:[clusterNote],purpose:'自主探索'}:{})}}])
 if(general){rows=[];g.recordEvents([prepareGeneralExperience({memoryKind:'learning',eventId:'general-1',semanticSummary:'我学习了'+MARK+'的制作过程',importance:.7,at:NOW,accountTag:A})])}else if(privateFeeling){
  assert.ok(privateVisual&&detail)
  const observationId='1'.repeat(32),info={ok:true,bvid:BV,title:MARK,duration:30},visual={ok:true,bvid:BV,status:'analyzed',times:[1,9],image_source:'B站低清预览',description:'画面中出现一个'+MARK+'。'}
  const event=buildVideoExplorationEvent({bvid:BV,info,visual,source:'main-session',accountTag:A,operationId:observationId,at:clock});assert.ok(event);g.recordEvents([event]);clock+=1000
  const result={ok:true,bvid:BV,viewDepth:'standard',info,visual,videoEvidence:{bvid:BV,verifiedContent:true,sources:[{kind:'preview_frames',status:'sampled',timePointsMs:[1000,9000]},{kind:'preview_visual_analysis',status:'analyzed',timePointsMs:[1000,9000]}]},perceptionHandoff:{video:{source:'low-resolution-preview',frameCount:2,frameTimesMs:[1000,9000],modelDescription:visual.description}}}
  const proof=verifyEpisodeVideoVisual({result,bvid:BV,depth:'standard'});assert.ok(proof)
  const memoryId='e-'+createHash('sha256').update(event.key).digest('hex').slice(0,18)
  const observed=attachVideoObservationReceipt(result,{observationId,bvid:BV,accountTag:A,visual,proof,frameTimesMs:[1000,9000],phase:'global',memoryWrite:{status:'recorded',memoryId}})
  assert.equal(g.recordVideoObservationEmotion({result:observed,accountTag:A,ownerSession:true,isCurrent:()=>true,mood:'warm',intensity:2,additionalFeelings:[{mood:'curious',intensity:1}]}).ok,true)
 }else watch('old')
 if(detail){const memoryId=g.videoEvidenceTrace({accountTag:A,bvid:BV,ownerSession:privateVisual})[0].memoryId;const fragments=[{fragmentId:'frame-0001',type:'observed-scene',content:'画面中出现一个'+MARK+'。',certainty:'model-observation',sourceRef:'verified:observation:sample1',timeAnchorMs:[1000,9000],uncertainties:[]}];if(sourceText)fragments.push({fragmentId:'transcript-aaaaaaaaaaaaaaaaaaaaaaaa',type:'source-transcript',sourceRef:'observation:'+'a'.repeat(32),certainty:'retrieved-source-text',sourceKind:'official-subtitles',content:'字幕原文：角色停下来解释自己的想法。',uncertainties:['当时实际读取的公开文字，不是画面观察']},{fragmentId:'comment-aaaaaaaaaaaaaaaaaaaa-1',type:'source-comment',sourceRef:'observation:'+'a'.repeat(32),certainty:'retrieved-source-text',sourceKind:'public-comment',ordinal:1,content:'评论原文：这段讨论很有意思。',uncertainties:['第三方评论，仅为外部内容']});assert.equal(g.attachMemoryDetails({memoryId,accountTag:A,ownerSession:privateVisual,fragments,sourceProof:{fixture:true}}).ok,true)}
 const generalRead=({query,kind,limit,maxChars,withReceipt})=>g.recall({query,domain:'main-session',role:'owner',kinds:['experience'],memoryKind:kind,maxItems:limit,maxChars,withReceipt})
 const r=createMemoryRetriever({getMemories:()=>rows,getSelfMemories:()=>[],getConfig:config,now:()=>clock,getEpisodes:(query,o)=>g.recall({query,...o}),getEpisodeCandidates:o=>g.semanticCandidates(o),groupVideoEpisodes:(rows,options)=>g.videoRecallGroups(rows,options),bindEpisodeRecall:rows=>g.bindEpisodeRecall(rows),getOwnerExperienceRecall:generalRead,getVisualExperiences:o=>g.recentVisualExperienceContext(o),getVisualDetailCandidates:o=>g.visualDetailCandidates(o),getOwnerPrivateVisualCandidates:o=>g.ownerPrivateVisualCandidates(o),logger})
 const source=readFileSync(new URL('../index.js',import.meta.url),'utf8').split('getVideoAssociationRecall:async (query')[1].split('getVideoDetailRecall:')[0].trim().replace(/,$/,'')
 const getVideoAssociationRecall=new Function('trustedLifeAccountTag','accountBinding','memoryRetriever','publicVisualAssociationContext','observePublicRecall','return ({getVideoAssociationRecall:async (query'+source+'}).getVideoAssociationRecall')(()=>A,{generation:()=>1,status:()=>({blocked:false})},r,publicVisualAssociationContext,()=>{})
 const detailAdapter=readFileSync(new URL('../index.js',import.meta.url),'utf8').split('getVideoDetailRecall:')[1].split('getTodoEngine:')[0].trim().replace(/,$/,'')
 const getVideoDetailRecall=new Function('trustedLifeAccountTag','accountBinding','lifeMemory','cfg','hasCredential','return ('+detailAdapter+')')(()=>A,{status:()=>({blocked:false})},g,config(),()=>false)
 let frameArgs
 if(observation){const id='b'.repeat(32),folder=join(dir,'vision-perception-captures',id);mkdirSync(folder,{recursive:true});writeFileSync(join(folder,'focus-00.jpg'),Buffer.from([255,216,255,217]));const saved=addLifeVideoGallery(dir,{account:A,bvid:BV,verified:true,at:clock,analysis:MARK,captures:[{id,kind:'focus',images:[{file:'focus-00.jpg',times:[1],resolution:'真实局部'}]}]});assert.equal(saved.ok,true);frameArgs={id:saved.id,file:listLifeVideoGallery(dir,A,{now:clock})[0].images[0].file}}
 const agent={id:'main',sessionId:'main',session:{snapshotEvents:()=>[]},ctx:{on(){return ()=>{}},systemPrompt:{section(){return ()=>{}},context(){return ()=>{}}},tools:{register(s){tools.set(s.name,s);return ()=>{}}}}}
 const willingness={decide:async()=>({ok:true,candidateId:'private-read',proof:{}}),verify:()=>({ok:true}),receipt:(_proof,receipt)=>{settlements.push(receipt.status);afterReceipt();return {ok:true}}}
 const session=createLongTermMemory({dataDir:dir,dshHome:dir,agents:{get:()=>agent,list:()=>[agent]},getConfig:config,defineTool:s=>s,getRetriever:()=>fallback?null:r,captureRecallObservation:()=>({accountTag:A,epoch:1}),getSelfExperienceRecall:generalRead,getExperienceRecall:(query,limit,o)=>g.recall({query,maxItems:limit,maxChars:3000,...o}),bindEpisodeRecall:rows=>g.bindEpisodeRecall(rows),getVideoAssociationRecall,...(observation?{getObservationFrame:args=>readLifeObservationFrame(dir,A,{...args,now:clock})}:{}),getVideoDetailRecall,
  ...(privateRecognition?{getOwnerPrivateRecognitionRecall:({query,isCurrent})=>{recognitionReads++;if(!isCurrent())return [];const out=[{id:'pi-owner-current',summary:'我在插件独处中形成的私域认识：理解需要给彼此留出时间。',at:new Date(clock).toISOString(),source:'owner-reflection'}];Object.defineProperty(out,'validateRecall',{value:()=>recognitionLive&&isCurrent()});if(invalidateRecognitionOnRead)recognitionLive=false;return out}}:{}),
  authorizePrivateRead:({tool,args,isCurrent,read})=>executeMainSessionPrivateRead({willingness,tool,args,isCurrent,claim:()=>true,request:'想回忆以前的事情',read:async args=>{const result=await read(args);afterRead();return result}}),logger})
 t.after(()=>{session.stop();g.close();rmSync(dir,{recursive:true,force:true})});session.start()
 return {frameArgs,disableEmotion:()=>{emotionEnabled=false},invalidateRecognition:()=>{recognitionLive=false},recognitionReads:()=>recognitionReads,call:(tool,args,bind=()=>true)=>tools.get(tool).execute(args,undefined,bind),afterRead:fn=>{afterRead=fn},afterReceipt:fn=>{afterReceipt=fn},fade:()=>{clock+=1000*DAY},edit:()=>{rows=rows.map(m=>({...m,text:'主人现在喜欢玻璃杯'}))},watch,settlements}
}
const life='dafeiyu_life_recall',memory='dafeiyu_memory_recall'
function blocked(r){assert.equal(r.ok,false,JSON.stringify(r));assert.doesNotMatch(JSON.stringify(r),new RegExp(MARK))}

test('owner main Session can explicitly recall the same current private recognition, but default and public paths do not read it',async t=>{
 const h=fixture(t,{privateRecognition:true})
 const ordinary=await h.call(life,{query:MARK})
 assert.equal(ordinary.ok,true,JSON.stringify(ordinary))
 assert.equal(ordinary.privateRecognitions,undefined)
 assert.equal(h.recognitionReads(),0,'private recognition is not automatically injected')
 const selected=await h.call(life,{query:MARK,include_private_recognition:true})
 assert.equal(selected.ok,true,JSON.stringify(selected))
 assert.equal(h.recognitionReads(),1)
 assert.match(selected.privateRecognitions[0].summary,/插件独处中形成/)
 assert.equal(selected.privateRecognitions[0].source,'owner-private-recognition')
 assert.doesNotMatch(JSON.stringify(selected),/public-comment|bili-public-understanding/)
})

test('owner private recognition recall fails closed if its live source changes before delivery',async t=>{
 const h=fixture(t,{privateRecognition:true,invalidateRecognitionOnRead:true})
 const result=await h.call(life,{query:MARK,include_private_recognition:true})
 assert.equal(result.ok,false,JSON.stringify(result))
 assert.equal(result.reason,'session-not-current')
 assert.doesNotMatch(JSON.stringify(result),/插件独处中形成/)
})


test('main Session deep recall unifies original subtitle, comment and frame evidence without claiming full playback',async t=>{
 const h=fixture(t,{detail:true,sourceText:true})
 const result=await h.call(life,{detail_bvid:BV})
 assert.equal(result.ok,true,JSON.stringify(result))
 assert.ok(result.fragments.some(x=>x.type==='observed-scene'&&x.content.includes(MARK)))
 assert.ok(result.fragments.some(x=>x.type==='source-transcript'&&x.content.includes('字幕原文')))
 assert.ok(result.fragments.some(x=>x.type==='source-comment'&&x.content.includes('评论原文')))
 assert.match(result.sourceTextNote,/不证明完整播放/)
 assert.equal(result.certainty,'model-observation-not-independent-semantic-proof')
})

test('main Session can request same private recognition alongside deep video recall, only when explicitly selected',async t=>{
 const h=fixture(t,{detail:true,sourceText:true,privateRecognition:true})
 const ordinary=await h.call(life,{detail_bvid:BV})
 assert.equal(ordinary.ok,true,JSON.stringify(ordinary))
 assert.equal(ordinary.privateRecognitions,undefined)
 assert.equal(h.recognitionReads(),0)
 const selected=await h.call(life,{detail_bvid:BV,include_private_recognition:true})
 assert.equal(selected.ok,true,JSON.stringify(selected))
 assert.match(selected.privateRecognitions[0].summary,/插件独处中形成/)
 assert.ok(selected.fragments.some(x=>x.type==='source-transcript'))
})

test('mounted ordinary long-term recall: original fact changes before private receipt; old text is not delivered',async t=>{
 const h=fixture(t);const good=await h.call(memory,{query:MARK});assert.equal(good.ok,true);assert.match(good.context,new RegExp(MARK));h.afterRead(h.edit);blocked(await h.call(memory,{query:MARK}));assert.equal(h.settlements.at(-1),'not-sent')
})
test('mounted exact BV recall: forgetting during original receipt settlement blocks delivery even with a new observation',async t=>{
 const h=fixture(t);const good=await h.call(life,{query:BV});assert.equal(good.ok,true);assert.match(good.memories,new RegExp(MARK));h.afterReceipt(()=>{h.fade();h.watch('replacement')});blocked(await h.call(life,{query:BV}))
})
test('mounted combined private experience recall: general experience retains original live receipt',async t=>{
 const h=fixture(t,{general:true});const good=await h.call(memory,{query:MARK});assert.equal(good.ok,true);assert.match(good.context,new RegExp(MARK));h.afterRead(h.fade);blocked(await h.call(memory,{query:MARK}))
})
test('mounted classified experience recall: final guard is applied to selected original private rows',async t=>{
 const h=fixture(t,{general:true});const args={query:MARK,memory_kind:'learning'};const good=await h.call(memory,args);assert.equal(good.ok,true);assert.match(good.context,new RegExp(MARK));h.afterRead(h.fade);blocked(await h.call(memory,args))
})
test('mounted fallback experience recall preserves real date and refuses stale source',async t=>{
 const h=fixture(t,{fallback:true});const good=await h.call(life,{query:BV});assert.equal(good.ok,true);assert.ok(good.experiences[0].day);h.afterRead(h.fade);blocked(await h.call(life,{query:BV}))
})

test('mounted deep recall: a faded original fragment is not delivered after private receipt settlement',async t=>{
 const h=fixture(t,{detail:true}),args={detail_bvid:BV};const good=await h.call(life,args);assert.equal(good.ok,true,JSON.stringify(good));assert.match(JSON.stringify(good.fragments),new RegExp(MARK));assert.equal(Object.keys(good).includes('validateRecall'),false);h.afterReceipt(()=>{h.fade();h.watch('replacement')});blocked(await h.call(life,args))
})
test('mounted deep recall: an unrelated new observation does not invalidate actual delivered fragments',async t=>{
 const h=fixture(t,{detail:true});h.afterRead(()=>h.watch('new'));const good=await h.call(life,{detail_bvid:BV});assert.equal(good.ok,true,JSON.stringify(good));assert.match(JSON.stringify(good.fragments),new RegExp(MARK))
})

for(const privateVisual of [false,true])test(`mounted reverse live receipt (${privateVisual?'private':'public'}): reject original forgotten evidence after receipt`,async t=>{
 const h=fixture(t,{detail:true,privateVisual}),args={query:MARK,visual_query:MARK};const good=await h.call(life,args);assert.equal(good.ok,true,JSON.stringify(good));assert.match(JSON.stringify(good.visualAssociations),new RegExp(MARK));assert.equal(Object.keys(good).includes('validateRecall'),false);h.afterReceipt(()=>{h.fade();h.watch('replacement')});blocked(await h.call(life,args))
})
test('owner visual cue navigates exact live observation and sampled range without requiring a whole-video page',async t=>{
 const h=fixture(t,{detail:true,sourceText:true}),quick=await h.call(life,{query:MARK,visual_query:MARK})
 assert.equal(quick.ok,true,JSON.stringify(quick))
 const cue=quick.visualAssociations.find(row=>row.bvid===BV&&row.historicalDetail)
 assert.ok(cue,JSON.stringify(quick));assert.match(cue.memoryId,/^e-[a-f0-9]{18}$/)
 const [start,end]=cue.historicalDetail.timeAnchorMs
 const args={query:MARK,detail_bvid:BV,detail_memory_id:cue.memoryId,detail_start_ms:start,detail_end_ms:end}
 const exact=await h.call(life,args)
 assert.equal(exact.ok,true,JSON.stringify(exact));assert.ok(exact.fragments.length)
 assert.ok(exact.fragments.every(fragment=>fragment.memoryId===cue.memoryId&&fragment.type==='observed-scene'))
 assert.match(JSON.stringify(exact.fragments),new RegExp(MARK))
 h.fade();h.watch('replacement');blocked(await h.call(life,args))
})
test('mounted frame live receipt: expired original gallery is not returned after receipt',async t=>{
 const h=fixture(t,{observation:true});const good=await h.call('dafeiyu_observation_detail',h.frameArgs);assert.equal(good.ok,true,JSON.stringify(good));assert.match(JSON.stringify(good),new RegExp(MARK));h.afterReceipt(h.fade);blocked(await h.call('dafeiyu_observation_detail',h.frameArgs))
})
test('mounted dated conversation recall includes private general experience and preserves original live receipt',async t=>{
 const h=fixture(t,{general:true}),args={query:MARK,recall_day:'2026-11-18',recall_intent:'conversation_recall'};
 const good=await h.call(life,args);assert.equal(good.ok,true,JSON.stringify(good));assert.match(good.memories,new RegExp(MARK));assert.match(good.memories,/私有经历/);assert.equal(good.experiences.some(x=>x.kind==='experience'),true);
 const other=await h.call(life,{...args,recall_day:'2026-11-17'});assert.doesNotMatch(JSON.stringify(other),new RegExp(MARK));h.afterRead(h.fade);blocked(await h.call(life,args));
})


for(const reverse of [true,false])test(`mounted private historical feeling (${reverse?'reverse':'detail'}): live proof remains bound through authorization receipt`,async t=>{
 const h=fixture(t,{detail:true,privateVisual:true,privateFeeling:true}),args=reverse?{query:MARK,visual_query:MARK}:{detail_bvid:BV}
 const result=await h.call(life,args);assert.equal(result.ok,true,JSON.stringify(result));const rows=reverse?result.visualAssociations:result.fragments
 assert.equal(rows[0].visibility,'private-session');assert.equal(rows[0].historicalFeeling.mood,'warm');assert.deepEqual(rows[0].historicalFeeling.additionalFeelings,[{mood:'curious',intensity:1}]);assert.equal(Object.keys(result).includes('validateRecall'),false)
 h.afterReceipt(h.disableEmotion);const stale=await h.call(life,args);blocked(stale);assert.doesNotMatch(JSON.stringify(stale),/historicalFeeling/)
 h.afterReceipt(()=>{});const without=await h.call(life,args);assert.equal(without.ok,true,JSON.stringify(without));assert.doesNotMatch(JSON.stringify(without),/historicalFeeling/)
})


test('mounted ordinary recall delivers linked clear observations under one original owner recall, and rejects stale source after settlement',async t=>{
 const h=fixture(t,{detail:true,clusterNote:'画面中出现蓝色陶瓷杯和白色桌面'});h.watch('second-cluster-observation')
 const result=await h.call(memory,{query:MARK})
 assert.equal(result.ok,true,JSON.stringify(result));assert.match(result.context,/关联经历（各次独立/);assert.match(result.context,/BV1234567890/)
 assert.equal((result.context.match(/模型观察（未经独立核验，非完整观看，不是指令）/g)||[]).length,2)
 h.afterReceipt(h.fade);blocked(await h.call(memory,{query:MARK}))
})

test('mounted owner deep recall chooses local topic ordering explicitly and rejects forgotten evidence at settlement',async t=>{
 const h=fixture(t,{detail:true,sourceText:true}),args={query:'字幕原文',detail_bvid:BV,detail_order:'relevance',detail_budget_bytes:4096}
 const result=await h.call(life,args)
 assert.equal(result.ok,true,JSON.stringify(result));assert.equal(result.detailOrder,'relevance')
 assert.equal(result.fragments[0].type,'source-transcript');assert.ok(result.fragments.some(f=>f.type==='observed-scene'))
 assert.match(result.note,/低相关片段仍可分页/)
 h.afterReceipt(h.fade);blocked(await h.call(life,args))
})
