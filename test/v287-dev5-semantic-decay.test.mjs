import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createLifeMemoryGateway,episodeHalfLife,__test as gatewayTest} from '../lib/life-memory-gateway.mjs'
import {createLifeReflection,__test as reflectionTest} from '../lib/life-reflection.mjs'
import {createLifeMemoryCoordinator} from '../lib/life-memory-coordinator.mjs'
import {createAutomaticSessionScope} from '../lib/session-integration-policy.mjs'
import {createLifeMemoryBackup,restoreLifeMemoryBackup,protectMemoryRollbackFiles} from '../lib/data-backup.mjs'
import {readAuthoritativeEpisodicSnapshot,createAuthoritativeEpisodicStorage} from '../lib/episodic-authority.mjs'
import {migrateEpisodicAuthority} from '../lib/episodic-cutover.mjs'
import {expandVideoObservationGroups,packVideoObservationGroups} from '../lib/video-memory-observation-groups.mjs'
import {fitDecayOffer,parseDecayCandidates} from '../lib/life-semantic-decay.mjs'
import {createMemoryRetriever} from '../lib/memory-retriever.mjs'
const DAY=86400000,T=Date.parse('2026-09-01T00:00:00Z'),A='a'.repeat(16),B='b'.repeat(16),BV='BV1234567890',name='life-memory/episodic.json'
const fuzzy='我好像接触过手工创作，对逐渐成形的过程仍有些印象。',trace='隐约记得有过手工创作的体验。'
const config=()=>({masterEnabled:true,mainSessionMemoryEnabled:true,mainSessionReflectionAuto:true,mainSessionMemoryAutoBili:true,mainSessionReflectionMinCandidates:2,mainSessionReflectionBatchSize:4,mainSessionMemoryHalfLifeDays:30})
const oldEvent=(kind,extra={})=>({kind,key:'semantic-old-'+kind,bvid:BV,at:T,accountTag:A,title:'木制飞鸟雕刻',text:'木材雕刻的学习过程非常有趣，慢慢打磨翅膀的边缘',...(kind==='watch'?{experience:{metadata:true,source:'bili-life',evidenceSchema:'life-video-evidence/v1',vision:true,visualReceipt:{source:'decoded-public-video',frameCount:3},visualSceneNotes:['用木材雕刻飞鸟的翅膀并打磨边缘。']}}:{}),...(kind==='social'?{actorUid:'1234',key:'social:1234:'+BV+':5678'}:{}),...extra})
const offerFrom=prompt=>{const m=prompt.match(/<decay_data>(.*?)<\/decay_data>/s);return m?JSON.parse(m[1]):[]}
const candidatesFrom=prompt=>JSON.parse(prompt.match(/\n<candidate_data>\s*(.*?)\s*<\/candidate_data>/s)[1])
function setup(t,engine='json'){
 const root=mkdtempSync(join(tmpdir(),'dsh-semantic-'));let clock=T,account=A,epoch=1,revision=1,conf=config(),g,reflection,coord,modelCalls=0,commits=[],stageChanges=[],lastPrompt='',sequence=0,respond=async prompt=>({memories:[],decay_candidates:offerFrom(prompt).map(e=>({ref:e.ref,summary:e.target==='fuzzy'?fuzzy:trace}))})
 const automaticSession=createAutomaticSessionScope(()=>({mode:'autonomous-life',revision}))
 const open=()=>createLifeMemoryGateway({dataDir:root,now:()=>clock,getAccountTag:()=>account,getConfig:()=>conf,getRelationship:()=>({stage:'friend'}),onEpisodeStageChanged:ids=>stageChanges.push(...ids),logger:{warn(){}}})
 g=open();if(engine==='sqlite'){g.close();assert.equal(migrateEpisodicAuthority({dataDir:root,checkExclusive:()=>true}).ok,true);g=open()}
 const makeReflection=()=>{reflection=createLifeReflection({dataDir:root,now:()=>clock,getAccountTag:()=>account,getAccountEpoch:()=>epoch,getConfig:()=>conf,automaticSession,memoryGateway:g,invokeModel:async(prompt,limit)=>{modelCalls++;lastPrompt=prompt;assert.equal(limit,14000);return JSON.stringify(await respond(prompt))},commitMemories:rows=>{commits.push(...rows);return {ok:true,added:rows.length,rows:rows.map((r,i)=>({...r,id:'insight-'+i}))}},logger:{warn(){}}});coord=createLifeMemoryCoordinator({dataDir:root,memoryGateway:g,lifeReflection:reflection,getAccountTag:()=>account,getAccountEpoch:()=>epoch,now:()=>clock,logger:{warn(){}}})}
 makeReflection();t.after(()=>{coord.stop();reflection.stop();g.close();rmSync(root,{recursive:true,force:true})})
 const file=join(root,name),read=()=>readAuthoritativeEpisodicSnapshot(file).snapshot,rows=()=>expandVideoObservationGroups(read().episodes),find=event=>rows().find(e=>e.id===gatewayTest.asEpisode(event,T).id)
 const atStage=(e,stage)=>Math.ceil(Math.max(e.at,e.reinforcedAt||e.at)+episodeHalfLife(e,e.relationHalfLifeDays||30)*({fuzzy:.6,trace:1.35,forgotten:2.6}[stage])*DAY)+1
 const add=async(event,{reflect=false}={})=>{assert.equal((await coord.recordEvents([event],{reflect})).ok,true);return find(event)}
 const run=async({force=false}={})=>{for(let i=0;i<2;i++){const n=++sequence;await add({kind:'comment',key:'normal-reflection-'+n,bvid:'BV'+String(n).padStart(10,'0'),at:clock,accountTag:account,text:'普通新鲜经历中有人讨论如何练习绘画'},{reflect:true})}return reflection.reflect({force})}
 return {root,file,rows,find,read,atStage,add,run,get g(){return g},get reflection(){return reflection},get calls(){return modelCalls},get prompt(){return lastPrompt},commits,stageChanges,conf,advance:t=>clock=t,reply:f=>respond=f,switchAccount:tag=>{account=tag;epoch++},switchPolicy:()=>revision++,reopen:()=>{coord.stop();reflection.stop();g.close();g=open();makeReflection()},replace(next){const storage=createAuthoritativeEpisodicStorage(file);try{storage.replace({...read(),episodes:packVideoObservationGroups(next)})}finally{storage.close?.()}},now:()=>clock}
}
for(const engine of ['json','sqlite'])for(const kind of ['watch','comment','social'])test(`${engine} ${kind}: real reflection -> adjacent stages -> recall -> restore -> terminal forgetting`,async t=>{
 const f=setup(t,engine),event=oldEvent(kind),initial=await f.add(event)
 const toFuzzy=f.atStage(initial,'fuzzy');f.advance(toFuzzy-DAY/2)
 f.reply(async prompt=>{const offered=offerFrom(prompt),normal=candidatesFrom(prompt);assert.equal(offered.length,1);assert.equal(offered[0].kind,kind);assert.equal(offered[0].stage,'clear');assert.equal(offered[0].text,initial.text);assert.ok(!normal.some(e=>e.text===initial.text));assert.ok(prompt.slice(prompt.indexOf('\n可选降质任务')).length<=1200);return {memories:[{candidate_ids:[normal[0].id],insight:'我发现持续练习需要逐步理解方法',behavior:'以后我会尝试从基础开始理解',kind:'experience',importance:.62}],decay_candidates:[{ref:offered[0].ref,summary:fuzzy}]}})
 const result=await f.run();assert.equal(result.ok,true,JSON.stringify(result));assert.equal(f.calls,1);assert.equal(f.commits.length,1);assert.equal(f.find(event).stage,'clear');assert.equal(f.find(event).text,initial.text);assert.equal(f.g.status().semanticDecay.accepted,1);assert.equal(f.g.status().semanticDecay.applied,0)
 const cleanBackup=createLifeMemoryBackup(f.root);assert.ok(!JSON.stringify(cleanBackup).includes(fuzzy),'unapplied candidate is not persisted')
 f.advance(toFuzzy);f.g.decay();const faded=f.find(event);assert.equal(faded.stage,'fuzzy');assert.equal(faded.text,fuzzy);assert.equal(faded.bvid,undefined);assert.equal(faded.emotionImprint,initial.emotionImprint);assert.ok(f.stageChanges.includes(initial.id));assert.equal(f.g.status().semanticDecay.applied,1)
 assert.equal(f.g.semanticCandidates({domain:'main-session',role:'owner',ids:[initial.id]})[0].summary,fuzzy)
 const newer=createLifeMemoryBackup(f.root),old=JSON.parse(newer.files[name]);old.episodes=packVideoObservationGroups(expandVideoObservationGroups(old.episodes).map(e=>e.id===initial.id?{...e,text:initial.fuzzy}:e));
 // Construct an older valid same-stage backup through the real exporter.
 f.replace(expandVideoObservationGroups(old.episodes));const stale=createLifeMemoryBackup(f.root);f.replace(expandVideoObservationGroups(JSON.parse(newer.files[name]).episodes));
 restoreLifeMemoryBackup(f.root,stale);assert.equal(f.find(event).text,fuzzy)
 const cold=protectMemoryRollbackFiles(f.root,stale.files);assert.equal(expandVideoObservationGroups(JSON.parse(cold[name]).episodes).find(e=>e.id===initial.id).text,fuzzy)
 f.reopen();assert.equal(f.find(event).text,fuzzy)
 const toTrace=f.atStage(f.find(event),'trace');f.advance(toTrace-DAY/2)
 f.reply(async prompt=>{const offered=offerFrom(prompt),target=offered.find(e=>e.kind===kind&&e.text===fuzzy);assert.ok(target,JSON.stringify(offered));assert.equal(target.stage,'fuzzy');assert.equal(target.target,'trace');assert.ok(!Object.values(target).includes(initial.text));return {memories:[],decay_candidates:[{ref:target.ref,summary:trace}]}})
 assert.equal((await f.run()).ok,true);assert.equal(f.calls,2);f.advance(toTrace);f.g.decay();assert.equal(f.find(event).stage,'trace');assert.equal(f.find(event).text,trace)
 f.advance(f.atStage(f.find(event),'forgotten'));f.g.decay();assert.equal(f.find(event).stage,'forgotten');assert.equal(f.find(event).text,'');assert.equal(f.g.semanticCandidates({domain:'main-session',role:'owner',ids:[initial.id]}).length,0);assert.equal(f.calls,2)
})
for(const scenario of ['omitted','duplicate','wrong-ref','overlong','identifier','model-failure','switch','policy','disabled','restart','reinforced','late','rollback-clock','clear-cache','jump'])test(`optional decay falls back without delaying natural fading: ${scenario}`,async t=>{
 const f=setup(t),event=oldEvent('comment'),initial=await f.add(event),due=f.atStage(initial,'fuzzy');f.advance(due-DAY/2)
 f.reply(async prompt=>{const offered=offerFrom(prompt);assert.equal(offered.length,1);const ref=offered[0].ref,valid={ref,summary:fuzzy};if(scenario==='model-failure')throw Error('synthetic model failure');if(scenario==='late')f.advance(due+1);return {memories:[],decay_candidates:scenario==='omitted'?undefined:scenario==='duplicate'?[valid,valid]:scenario==='wrong-ref'?[{...valid,ref:'d-other'}]:scenario==='overlong'?[{...valid,summary:'字'.repeat(121)}]:scenario==='identifier'?[{...valid,summary:'我记得BV1234567890'}]:[valid]}})
 const result=await f.run();assert.equal(result.ok,scenario!=='model-failure');assert.equal(f.calls,1)
 if(scenario==='switch'){f.switchAccount(B);f.switchAccount(A)}
 if(scenario==='policy')f.switchPolicy()
 if(scenario==='disabled')f.conf.mainSessionMemoryEnabled=false
 if(scenario==='restart')f.reopen()
 if(scenario==='reinforced'){const current=f.find(event);f.replace(f.rows().map(e=>e.id===initial.id?{...current,reinforcedAt:due-DAY/2,reinforceCount:1}:e));f.g.decay();assert.equal(f.find(event).stage,'clear');f.advance(f.atStage(f.find(event),'fuzzy'))}
 else if(scenario==='rollback-clock'){f.advance(T);f.g.decay();f.advance(due)}
 else if(scenario==='jump')f.advance(f.atStage(initial,'trace'))
 else{if(scenario==='clear-cache')f.g.clearSemanticDecay();f.advance(due+1)}
 f.g.decay();assert.equal(f.find(event).stage,scenario==='jump'?'trace':'fuzzy');assert.equal(f.find(event).text,scenario==='jump'?initial.trace:initial.fuzzy);assert.equal(f.g.status().semanticDecay.applied,0)
})
test('manual reflection, private scope, selection-only and impression-only tasks do not trigger extra decay calls',async t=>{
 const f=setup(t),selected=oldEvent('watch',{key:'selected-only',experience:undefined}),priv=oldEvent('watch',{key:'private-watch',experience:{metadata:true,source:'main-session',evidenceSchema:'life-video-evidence/v1'}}),initial=await f.add(oldEvent('comment'))
 await f.add(selected);await f.add(priv);f.advance(f.atStage(initial,'fuzzy')-DAY/2)
 f.reply(async prompt=>{assert.equal(offerFrom(prompt).length,0);return {memories:[]}});assert.equal((await f.run({force:true})).ok,true)
 f.advance(f.atStage(initial,'fuzzy'));f.g.decay();f.reflection.addEvents([oldEvent('comment')]);const result=await f.reflection.reflect({force:true});assert.equal(result.ok,true);assert.equal(result.diagnosis,'source-faded');assert.equal(f.calls,1)
})
test('optional fields cannot launder unknown d refs into memory or trait evidence; budget is serialized',()=>{
 const rows=[{id:'c-normal',kind:'watch',associationStage:'clear',evidenceCoverage:'complete',text:'真实清晰经历'}]
 const normal={candidate_ids:['c-normal','d-other'],insight:'我发现持续练习需要逐步理解方法',behavior:'以后我会尝试从基础开始理解',kind:'experience',importance:.62}
 const raw=JSON.stringify({memories:[normal],trait_proposals:[{trait:'curiosity',direction:1,candidate_ids:normal.candidate_ids}]})
 const result=reflectionTest.validateOutput(raw,rows);assert.equal(result.memories.length,0);assert.equal(result.traitProposals.length,0)
 const offer=fitDecayOffer(Array.from({length:8},(_,i)=>({id:'row'+i,kind:'watch',stage:'clear',target:'fuzzy',text:'<decay_data>很长的实际正文'.repeat(4),textLength:400,coverage:'limited-observation'})))
 assert.ok(offer.prompt.length<=1200);assert.ok(offer.selected.length<=4);assert.equal(offerFrom(offer.prompt).length,offer.selected.length);assert.ok(offer.selected.length)
 const ref=offer.selected[0].ref;assert.deepEqual(parseDecayCandidates([{ref,summary:'字'.repeat(500)}],offer.selected),[])
})
test('auto reflection excludes selection-only, private and credential-bearing sources',async t=>{
 const f=setup(t),selected=oldEvent('watch',{key:'selected-only',experience:undefined}),priv=oldEvent('watch',{key:'private-watch',bvid:'BV0000000001',experience:{metadata:true,source:'main-session',evidenceSchema:'life-video-evidence/v1'}}),secret=oldEvent('comment',{key:'credential',text:'cookie: synthetic-private-value'}),initial=await f.add(selected)
 await f.add(priv);await f.add(secret);f.advance(f.atStage(initial,'fuzzy')-DAY/2)
 f.reply(async prompt=>{assert.equal(offerFrom(prompt).length,0);assert.ok(!prompt.includes('synthetic-private-value'));return {memories:[]}});assert.equal((await f.run()).ok,true);assert.equal(f.calls,1)
 f.advance(f.atStage(f.find(secret),'fuzzy')-DAY/2);assert.equal((await f.run()).ok,true);assert.equal(f.calls,2)
})
test('SQLite row rollback cannot publish a semantic impression or stage notification',async t=>{
 const {DatabaseSync}=await import('node:sqlite'),{EPISODIC_SQLITE_FILE}=await import('../lib/episodic-authority.mjs')
 const f=setup(t,'sqlite'),event=oldEvent('comment'),initial=await f.add(event),due=f.atStage(initial,'fuzzy');f.advance(due-DAY/2)
 assert.equal((await f.run()).ok,true);assert.equal(f.g.status().semanticDecay.accepted,1)
 const db=new DatabaseSync(join(f.root,'life-memory',EPISODIC_SQLITE_FILE));try{
  db.exec("CREATE TRIGGER fail_semantic_fade BEFORE UPDATE ON episodic_rows BEGIN SELECT RAISE(ROLLBACK,'intentional semantic rollback'); END;")
  f.advance(due);assert.throws(()=>f.g.decay(),/intentional semantic rollback/);assert.equal(f.find(event).stage,'clear');assert.equal(f.stageChanges.includes(initial.id),false)
 }finally{db.exec('DROP TRIGGER IF EXISTS fail_semantic_fade');db.close()}
 f.g.decay();assert.equal(f.find(event).stage,'fuzzy');assert.equal(f.find(event).text,initial.fuzzy);assert.equal(f.g.status().semanticDecay.applied,0);assert.equal(f.calls,1)
})
test('a vector hit obtained before fading cannot select the later impression by obsolete relevance',async t=>{
 for(const route of ['owner','social','retrieve']){
  let row={id:'ep-decay',kind:'watch',stage:'clear',summary:'具体飞鸟翅膀制作过程',bvid:BV,at:'2026-09-01T00:00:00Z'}
  const r=createMemoryRetriever({getMemories:()=>[],getConfig:()=>({mainSessionMemoryEnabled:true,mainSessionMemoryEmbeddingEnabled:true}),getEpisodes:()=>[],getEpisodeCandidates:opts=>!opts.ids||opts.ids.includes(row.id)?[row]:[],semanticSearch:async()=>{row={id:row.id,kind:'watch',stage:'fuzzy',summary:'隐约记得手工创作',at:''};return {ready:true,items:[{id:'episode:'+row.id,score:.99}]}},getAccount:()=>({activeUid:'999',oldUids:[]})})
  const result=route==='owner'?await r.ownerSearchAsync('飞鸟翅膀'):route==='social'?await r.socialContextAsync('飞鸟翅膀',{actorUid:'123',role:'friend'}):await r.retrieve('飞鸟翅膀','chat')
  assert.doesNotMatch(JSON.stringify(result),/具体飞鸟翅膀制作过程|隐约记得手工创作/,route)
 }
})
test('a grouped root and child have independent opaque offers; fading the root does not transfer an impression to the child',async t=>{
 const f=setup(t),root=oldEvent('watch',{key:'video-explore:semantic-root'}),child=oldEvent('watch',{key:'video-explore:semantic-child',at:T+DAY/8,title:'第二次木雕观察'}),first=await f.add(root);f.advance(T+DAY/8);const second=await f.add(child)
 assert.equal(f.read().episodes.find(e=>e.id===first.id).visualObservations[0].id,second.id)
 const due=f.atStage(first,'fuzzy');f.advance(due-DAY/2)
 f.reply(async prompt=>{const offered=offerFrom(prompt),a=offered.find(e=>e.text===first.text),b=offered.find(e=>e.text===second.text);assert.ok(a&&b);assert.notEqual(a.ref,b.ref);return {memories:[],decay_candidates:[{ref:a.ref,summary:fuzzy}]}})
 assert.equal((await f.run()).ok,true);f.advance(due);f.g.decay();assert.equal(f.find(root).text,fuzzy);assert.equal(f.find(child).stage,'clear');assert.equal(f.find(child).text,second.text)
 f.advance(f.atStage(second,'fuzzy'));f.g.decay();assert.equal(f.find(child).text,second.fuzzy);assert.equal(f.g.status().semanticDecay.applied,1)
})
test('JSON authority write failure leaves the original row and no false adoption',async t=>{
 const {renameSync,mkdirSync}=await import('node:fs'),f=setup(t),event=oldEvent('comment'),initial=await f.add(event),due=f.atStage(initial,'fuzzy');f.advance(due-DAY/2)
 assert.equal((await f.run()).ok,true);let moved=false
 // Fail the real authority path after reading the source and before the save.
 Object.defineProperty(f.conf,'mainSessionMemoryEnabled',{configurable:true,get(){if(!moved){renameSync(f.file,f.file+'.saved');mkdirSync(f.file);moved=true}return true}})
 try{f.advance(due);assert.throws(()=>f.g.decay());assert.equal(moved,true);assert.equal(f.stageChanges.includes(initial.id),false)}
 finally{Object.defineProperty(f.conf,'mainSessionMemoryEnabled',{configurable:true,writable:true,value:true});if(moved){rmSync(f.file,{recursive:true});renameSync(f.file+'.saved',f.file)}}
 assert.equal(f.find(event).stage,'clear');f.g.decay();assert.equal(f.find(event).text,initial.fuzzy);assert.equal(f.g.status().semanticDecay.applied,0);assert.equal(f.calls,1)
})
test('an account round trip inside model inference cannot commit the optional impression',async t=>{
 const f=setup(t),event=oldEvent('comment'),initial=await f.add(event),due=f.atStage(initial,'fuzzy');f.advance(due-DAY/2)
 f.reply(async prompt=>{const offered=offerFrom(prompt);assert.equal(offered.length,1);f.switchAccount(B);f.switchAccount(A);return {memories:[],decay_candidates:[{ref:offered[0].ref,summary:fuzzy}]}})
 assert.equal((await f.run()).ok,false);f.advance(due);f.g.decay();assert.equal(f.find(event).text,initial.fuzzy);assert.equal(f.g.status().semanticDecay.applied,0);assert.equal(f.calls,1)
})
