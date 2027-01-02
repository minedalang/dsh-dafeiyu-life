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
import {createPrivateConversationExperiences} from '../lib/private-conversation-experiences.mjs'
import {createLongTermMemory} from '../lib/long-term-memory.mjs'
import {createAutonomousPlanner} from '../lib/autonomous-planner.mjs'
import {createLifeOpportunities} from '../lib/life-opportunities.mjs'
import {createLifeDecisionTrace} from '../lib/life-decision-trace.mjs'
import {prepareGeneralExperience,validGeneralExperienceEpisode} from '../lib/life-general-experience.mjs'
import {verifiedLifeActionEvent} from '../lib/life-action-memory.mjs'
import {createBackup} from '../lib/data-backup.mjs'
import {createMemoryRetriever} from '../lib/memory-retriever.mjs'
const DAY=86400000,T=Date.parse('2026-09-01T00:00:00Z'),A='a'.repeat(16),B='b'.repeat(16),BV='BV1234567890',name='life-memory/episodic.json'
const fuzzy='我好像接触过手工创作，对逐渐成形的过程仍有些印象。',trace='隐约记得有过手工创作的体验。'
const config=()=>({masterEnabled:true,mainSessionMemoryEnabled:true,mainSessionReflectionAuto:true,mainSessionMemoryAutoBili:true,mainSessionReflectionMinCandidates:2,mainSessionReflectionBatchSize:4,mainSessionMemoryHalfLifeDays:30})
const oldEvent=(kind,extra={})=>({kind,key:'semantic-old-'+kind,bvid:BV,at:T,accountTag:A,title:'木制飞鸟雕刻',text:'木材雕刻的学习过程非常有趣，慢慢打磨翅膀的边缘',...(kind==='watch'?{experience:{metadata:true,source:'bili-life',evidenceSchema:'life-video-evidence/v1',vision:true,visualReceipt:{source:'decoded-public-video',frameCount:3},visualSceneNotes:['用木材雕刻飞鸟的翅膀并打磨边缘。']}}:{}),...(kind==='social'?{actorUid:'1234',key:'social:1234:'+BV+':5678'}:{}),...extra})
const offerFrom=prompt=>{const m=prompt.match(/<decay_data>(.*?)<\/decay_data>/s);return m?JSON.parse(m[1]):[]}
const candidatesFrom=prompt=>JSON.parse(prompt.match(/\n<candidate_data>\s*(.*?)\s*<\/candidate_data>/s)[1])
function setup(t,engine='json',{realMemory=false,privateScope=false}={}){
 const root=mkdtempSync(join(tmpdir(),'dsh-semantic-'));let clock=T,account=A,epoch=1,revision=1,conf=config(),g,reflection,coord,modelCalls=0,commits=[],stageChanges=[],lastPrompt='',sequence=0,respond=async prompt=>({memories:[],decay_candidates:offerFrom(prompt).map(e=>({ref:e.ref,summary:e.target==='fuzzy'?fuzzy:trace}))})
 const automaticSession=createAutomaticSessionScope(()=>({mode:'autonomous-life',revision}))
 const open=()=>createLifeMemoryGateway({dataDir:root,now:()=>clock,getAccountTag:()=>account,getConfig:()=>conf,getRelationship:()=>({stage:'friend'}),onEpisodeStageChanged:ids=>stageChanges.push(...ids),logger:{warn(){}}})
 g=open();if(engine==='sqlite'){g.close();assert.equal(migrateEpisodicAuthority({dataDir:root,checkExclusive:()=>true}).ok,true);g=open()}
 const memory=realMemory?createLongTermMemory({dataDir:root,dshHome:root,getConfig:()=>({...conf,mainSessionId:'main'}),defineTool:x=>x}):null
 const makeReflection=()=>{reflection=createLifeReflection({dataDir:root,now:()=>clock,getAccountTag:()=>account,getAccountEpoch:()=>epoch,getConfig:()=>conf,automaticSession,memoryGateway:g,preparePrivateDecayScope:privateScope?({visibility,subjectUid,accountTag})=>{const e=epoch,r=revision;return {scopes:[{visibility,subjectUid,accountTag}],canAdopt:()=>account===accountTag&&epoch===e&&revision===r}}:null,invokeModel:async(prompt,limit)=>{modelCalls++;lastPrompt=prompt;assert.equal(limit,14000);return JSON.stringify(await respond(prompt))},commitMemories:rows=>{commits.push(...rows);if(memory)return memory.addReflectedMemories(rows);return {ok:true,added:rows.length,rows:rows.map((r,i)=>({...r,id:'insight-'+i}))}},logger:{warn(){}}});coord=createLifeMemoryCoordinator({dataDir:root,memoryGateway:g,lifeReflection:reflection,getAccountTag:()=>account,getAccountEpoch:()=>epoch,now:()=>clock,logger:{warn(){}}})}
 makeReflection();t.after(()=>{coord.stop();reflection.closeAndWait();g.close();rmSync(root,{recursive:true,force:true})})
 const file=join(root,name),read=()=>readAuthoritativeEpisodicSnapshot(file).snapshot,rows=()=>expandVideoObservationGroups(read().episodes),find=event=>rows().find(e=>e.id===gatewayTest.asEpisode(event,T).id)
 const atStage=(e,stage)=>Math.ceil(Math.max(e.at,e.reinforcedAt||e.at)+episodeHalfLife(e,e.relationHalfLifeDays||30)*({fuzzy:.6,trace:1.35,forgotten:2.6}[stage])*DAY)+1
 const add=async(event,{reflect=false}={})=>{assert.equal((await coord.recordEvents([event],{reflect})).ok,true);return find(event)}
 const run=async({force=false}={})=>{for(let i=0;i<2;i++){const n=++sequence;await add({kind:'comment',key:'normal-reflection-'+n,bvid:'BV'+String(n).padStart(10,'0'),at:clock,accountTag:account,text:'普通新鲜经历中有人讨论如何练习绘画'},{reflect:true})}return reflection.reflect({force})}
 return {root,file,rows,find,read,atStage,add,run,memory,record:(events,opts)=>coord.recordEvents(events,opts),get g(){return g},get reflection(){return reflection},get calls(){return modelCalls},get prompt(){return lastPrompt},commits,stageChanges,conf,advance:t=>clock=t,reply:f=>respond=f,switchAccount:tag=>{account=tag;epoch++},switchPolicy:()=>revision++,reopen:()=>{coord.stop();reflection.closeAndWait();g.close();g=open();makeReflection()},replace(next){const storage=createAuthoritativeEpisodicStorage(file);try{storage.replace({...read(),episodes:packVideoObservationGroups(next)})}finally{storage.close?.()}},now:()=>clock}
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

const privateEvent=(uid='123',extra={})=>({kind:'private-social',key:'private:friend-dm:'+uid.padStart(20,'0'),source:'friend-dm',visibility:'friend-private',subjectUid:uid,accountTag:A,sensitivity:'low',privacyReviewed:true,text:'我记得这次和对方聊到手工创作以及逐渐成形的具体方法和实际学习过程',at:T,...extra})
for(const engine of ['json','sqlite'])for(const revoke of [false,true])test(`${engine} DM original claim settles before semantic adoption; contact revoke=${revoke}`,async t=>{
 const f=setup(t,engine),event=privateEvent(),initial=await f.add(event);await f.add(privateEvent('456',{text:'我和另一位熟人讨论了独立的天文观测话题'}))
 const due=f.atStage(initial,'fuzzy');f.advance(due-DAY/2);let permitted=true,calls=0
 const worker=createPrivateConversationExperiences({dataDir:f.root,getAccountTag:()=>A,now:f.now,getConfig:()=>f.conf,recordEvents:f.record,prepareDecay:({accountTag,uid,role,isCurrent,maxChars})=>{
  assert.equal(role,'friend');assert.equal(uid,'123');assert.equal(isCurrent(),true)
  const offer=f.g.prepareSemanticDecay({scopes:[{visibility:'friend-private',subjectUid:uid,accountTag}],canAdopt:()=>permitted,isCurrent,maxChars})
  return {prompt:offer.prompt,accept:value=>f.g.acceptSemanticDecay(offer,value)}
 },invokeModel:async(prompt,limit)=>{calls++;assert.equal(limit,1700);const rows=offerFrom(prompt);assert.equal(rows.length,1);assert.equal(rows[0].text,initial.text);assert.ok(!prompt.includes('天文观测'));return JSON.stringify({experiences:[],decay_candidates:[{ref:rows[0].ref,summary:fuzzy}]})},logger:{warn(){}}})
 t.after(()=>worker.closeAndWait());await worker.observe({uid:'123',eventId:'new',text:'聊一聊新的手工制作',at:f.now()});await worker.markSettled({uid:'123'});assert.equal((await worker.tick()).ok,true);assert.equal(worker.status().pendingSegments,0);assert.equal(calls,1);assert.equal(f.g.status().semanticDecay.accepted,1)
 if(revoke)permitted=false
 f.advance(due);f.g.decay();assert.equal(f.find(event).stage,'fuzzy');assert.equal(f.find(event).text,revoke?initial.fuzzy:fuzzy)
 assert.equal(f.g.semanticCandidates({domain:'bili-dm',role:'friend',actorUid:'456',ids:[initial.id]}).length,0)
})
for(const engine of ['json','sqlite'])test(`${engine} general local experience and private action use original stages and backup boundaries`,async t=>{
 const f=setup(t,engine);f.switchAccount('')
 const event=prepareGeneralExperience({memoryKind:'learning',eventId:'local-experience',sourceText:'本次自报学习经历',semanticSummary:'我尝试整理手工创作笔记并思考逐渐成形的方法',accountTag:'',at:T,importance:.65});assert.ok(event)
 const initial=await f.add(event),due=f.atStage(initial,'fuzzy');f.advance(due-DAY/2)
 const offer=f.g.prepareSemanticDecay({scopes:[{visibility:'private-session',accountTag:''}],isCurrent:()=>true,canAdopt:()=>true});assert.equal(offer.refs.length,1);assert.equal(f.g.acceptSemanticDecay(offer,[{ref:offer.refs[0],summary:fuzzy}]),1)
 f.advance(due);f.g.decay();const live=f.find(event);assert.equal(live.text,fuzzy);assert.equal(validGeneralExperienceEpisode(live),true);assert.equal(f.g.semanticCandidates({domain:'main-session',role:'owner',kinds:['experience']})[0].summary,fuzzy)
 const full=createLifeMemoryBackup(f.root);assert.ok(JSON.stringify(full).includes(fuzzy));assert.ok(!JSON.stringify(createBackup({root:f.root,config:{}})).includes(fuzzy))
 f.switchAccount(A);const action=verifiedLifeActionEvent({action:'dm_reply',verified:true,accountTag:A,sourceId:'actual-send-identity',at:f.now()});assert.ok(action)
 const a=await f.add(action),dueA=f.atStage(a,'fuzzy');f.advance(dueA-DAY/2)
 const o=f.g.prepareSemanticDecay({scopes:[{visibility:'private-action',accountTag:A}],isCurrent:()=>true,canAdopt:()=>true});assert.equal(o.refs.length,1);assert.ok(!o.prompt.includes('actual-send-identity'));const note='我记得曾经有过一次私下交流'
 assert.equal(f.g.acceptSemanticDecay(o,[{ref:o.refs[0],summary:note}]),1);f.advance(dueA);f.g.decay();assert.equal(f.find(action).text,note)
 const ordinary=createBackup({root:f.root,config:{}}),complete=createLifeMemoryBackup(f.root);assert.ok(!JSON.stringify(ordinary).includes(note));assert.ok(JSON.stringify(complete).includes(note))
})
test('public action candidates do not enter the original reflection facts or trigger their own request',async t=>{
 const f=setup(t),event=verifiedLifeActionEvent({action:'video_like',bvid:BV,title:'手工创作过程',verified:true,accountTag:A,sourceId:'verified-like-source',at:T}),initial=await f.add(event)
 f.advance(f.atStage(initial,'fuzzy')-DAY/2);f.reply(async prompt=>{const rows=offerFrom(prompt);assert.equal(rows.length,1);assert.equal(rows[0].kind,'action');assert.ok(candidatesFrom(prompt).every(x=>x.kind!=='action'));return {memories:[],decay_candidates:[{ref:rows[0].ref,summary:'我还记得曾对一个手工创作作品表达喜欢'}]}})
 assert.equal((await f.run()).ok,true);f.advance(f.atStage(initial,'fuzzy'));f.g.decay();assert.equal(f.find(event).text,'我还记得曾对一个手工创作作品表达喜欢');assert.equal(f.calls,1)
})
test('new settled recognition uses an independent internal projection only while its exact faded source remains live',async t=>{
 const f=setup(t,'json',{realMemory:true}),insight='我体会到安静观察也能带来细微的乐趣'
 f.reply(async prompt=>{const row=candidatesFrom(prompt)[0];return {memories:[{candidate_ids:[row.id],kind:'recognition',insight,evidence_quote:'讨论如何练习绘画',retention_reason:'这样的认识值得在日常观察中记住'}]}})
 assert.equal((await f.run()).ok,true);const rows=f.memory.activeRecognitions();assert.equal(rows.length,1);assert.deepEqual(rows[0].reflectionContinuity,{kind:'recognition',accountTag:A})
 const publicRead=()=>f.reflection.publicInsightContext({getMemories:f.memory.activeMemories}),privateRead=()=>f.reflection.recognitionContext({getMemories:f.memory.activeRecognitions})
 assert.equal(publicRead().length,1);assert.deepEqual(privateRead(),[])
 const source=f.rows().find(e=>e.id===publicRead()[0].sourceIds[0]);f.advance(f.atStage(source,'fuzzy'));f.g.decay();assert.deepEqual(publicRead(),[]);const context=privateRead();assert.equal(context.length,1);assert.equal(context[0].insight,insight);assert.ok(!Object.hasOwn(context[0],'sourceIds'))
 f.switchAccount(B);assert.deepEqual(privateRead(),[]);f.switchAccount(A);assert.equal(privateRead().length,1)
 f.advance(f.atStage(source,'forgotten'));f.g.decay();assert.deepEqual(privateRead(),[]);assert.equal(f.memory.activeRecognitions().length,1)
})
test('same-contact private reflection adopts an impression without borrowing another contact or making it a new fact',async t=>{
 const f=setup(t,'json',{privateScope:true}),event=privateEvent(),initial=await f.add(event);await f.add(privateEvent('456'))
 const due=f.atStage(initial,'fuzzy');f.advance(due-DAY/2)
 for(let i=0;i<2;i++)await f.add(privateEvent('123',{key:'private:friend-dm:'+String(i+900).padStart(20,'0'),at:f.now(),text:'我和对方讨论了新的观察和学习方法'}),{reflect:true})
 f.reply(async prompt=>{const offered=offerFrom(prompt);assert.equal(offered.length,1);assert.equal(offered[0].kind,'private-social');assert.ok(candidatesFrom(prompt).every(r=>r.text!==initial.text));return {memories:[],decay_candidates:[{ref:offered[0].ref,summary:fuzzy}]}})
 const result=await f.reflection.reflect();assert.equal(result.ok,true,JSON.stringify(result));assert.equal(f.calls,1);assert.equal(f.g.status().semanticDecay.accepted,1);f.advance(due);f.g.decay();assert.equal(f.find(event).text,fuzzy);assert.equal(f.g.reflectionEvidence([event.key],{visibility:'friend-private',subjectUid:'456'}).length,0)
})

test('warm SQLite grouped semantic fading rolls back the local transaction and never publishes a failed impression',async t=>{
 const {DatabaseSync}=await import('node:sqlite'),{EPISODIC_SQLITE_FILE}=await import('../lib/episodic-authority.mjs')
 const f=setup(t,'sqlite'),event=oldEvent('watch',{key:'video-explore:indexed-semantic-root'}),initial=await f.add(event)
 f.advance(T+DAY/8);const child=oldEvent('watch',{key:'video-explore:indexed-semantic-child',at:T+DAY/8,title:'第二次木雕观察'}),second=await f.add(child),due=f.atStage(initial,'fuzzy')
 f.advance(due-DAY/2);f.reply(async prompt=>({memories:[],decay_candidates:offerFrom(prompt).filter(e=>e.text===initial.text).map(e=>({ref:e.ref,summary:fuzzy}))}))
 assert.equal((await f.run()).ok,true);assert.equal(f.g.status().semanticDecay.accepted,1)
 const query={domain:'main-session',role:'owner',ids:[initial.id,second.id]};assert.equal(f.g.semanticCandidates(query).length,2)
 const previous=f.read(),db=new DatabaseSync(join(f.root,'life-memory',EPISODIC_SQLITE_FILE)),proto=Object.getPrototypeOf(db.prepare('SELECT 1'));db.close()
 const run=proto.run,iterate=proto.iterate;let injected=false,scans=0
 proto.run=function(...args){if(!injected&&/^UPDATE episodic_rows SET body=/.test(this.sourceSQL)){injected=true;throw Error('local semantic transaction failure')}return run.apply(this,args)}
 proto.iterate=function(...args){if(this.sourceSQL==='SELECT id,position,body FROM episodic_rows ORDER BY position')scans++;return iterate.apply(this,args)}
 try{f.advance(due);assert.throws(()=>f.g.semanticCandidates(query),/local semantic transaction failure/);assert.equal(injected,true);assert.equal(scans,0)}finally{proto.run=run;proto.iterate=iterate}
 assert.deepEqual(f.read(),previous);assert.equal(f.stageChanges.includes(initial.id),false)
 f.g.semanticCandidates(query);assert.equal(f.find(event).text,initial.fuzzy);assert.equal(f.find(child).text,second.text);assert.equal(f.g.status().semanticDecay.applied,0)
})

for(const engine of ['json','sqlite'])test(engine+' long-term subjective recognition remains private after revision, preserves evidence and original lifecycle',async t=>{
 const f=setup(t,engine,{realMemory:true}),insight='我体会到安静观察也能带来细微的乐趣',revised='我越来越觉得从不同角度观察能够发现新的意义'
 f.reply(async prompt=>{const row=candidatesFrom(prompt)[0];return {memories:[{candidate_ids:[row.id],kind:'recognition',insight,evidence_quote:'讨论如何练习绘画',retention_reason:'这样的认识值得在日常观察中记住'}]}})
 assert.equal((await f.run()).ok,true)
 const publicRead=()=>f.reflection.publicInsightContext({getMemories:f.memory.activeMemories})
 const privateRead=()=>f.reflection.recognitionContext({getMemories:f.memory.activeRecognitions,includeRestricted:true})
 const read=()=>[...publicRead(),...privateRead()]
 const first=read()[0],stored=f.memory.activeRecognitions()[0],before=f.rows()
 const update=(op,text,proof)=>f.memory.updateRecognition({accountTag:A,id:first.id,op,text,isCurrent:()=>read().some(r=>r.id===first.id&&r.proof===proof)})
 assert.equal(update('revise',revised,first.proof).ok,true)
 const next=privateRead()[0];assert.equal(next.insight,revised);assert.notEqual(next.proof,first.proof)
 assert.deepEqual(publicRead(),[]);assert.deepEqual(f.reflection.recognitionContext({getMemories:f.memory.activeRecognitions}),[])
 assert.ok(!f.memory.activeMemories().some(row=>row.id===first.id))
 const business=createBackup({root:f.root,config:{}})
 assert.ok(!JSON.stringify(business).includes(revised))
 // Use the detached business file snapshot on the same authority; it must not
 // overwrite the restricted local row just because that row was not exported.
 assert.ok(!JSON.parse(business.files['long-term-memory/dafeiyu.json']).memories.some(row=>row.id===first.id))
 assert.ok(JSON.stringify(createLifeMemoryBackup(f.root)).includes(revised))
 f.reopen();assert.equal(privateRead()[0].insight,revised);assert.deepEqual(publicRead(),[])
 f.switchAccount(B);assert.deepEqual(privateRead(),[]);f.switchAccount(A)
 const live=f.memory.activeRecognitions()[0];assert.deepEqual(live.evidenceKeys,stored.evidenceKeys);assert.equal(live.sourceKey,stored.sourceKey);assert.equal(live.activationAnchor,stored.activationAnchor)
 assert.deepEqual(f.rows(),before);assert.equal(update('release',undefined,first.proof).ok,false)
 assert.equal(update('release',undefined,next.proof).ok,true)
 assert.deepEqual(read(),[]);assert.deepEqual(f.memory.activeRecognitions(),[])
 assert.equal(f.memory.addReflectedMemories([{text:insight,sourceKey:stored.sourceKey,candidateIds:stored.evidenceKeys,kind:'recognition',reflectionContinuity:stored.reflectionContinuity}]).added,0)
 assert.deepEqual(f.memory.activeRecognitions(),[]);assert.deepEqual(f.rows(),before)
})

for(const engine of ['json','sqlite'])test(engine+' real experience, retained thought and recognition remain distinct through later Life choices',async t=>{
 const f=setup(t,engine,{realMemory:true}),insight='我体会到慢慢观察也能带来细微的乐趣',thought='想知道熟悉的事物为何有时会带来不同感受',revised='我更愿意保留对熟悉事物的好奇，不急着给体验下结论',nextThought='或许以后可以换个角度观察熟悉的事物'
 f.reply(async prompt=>{const row=candidatesFrom(prompt)[0];return {memories:[{candidate_ids:[row.id],kind:'recognition',insight,evidence_quote:'讨论如何练习绘画',retention_reason:'这样的认识值得在日常观察中记住'}]}})
 assert.equal((await f.run()).ok,true)
 const original=f.memory.activeRecognitions()[0],originalEpisodes=f.rows(),reflectionCalls=f.calls
 assert.ok(original);assert.equal(original.text,insight)
 const cfg=Object.assign(f.conf,{lifeAgentMode:'active',autonomousPlannerEnabled:true,mainSessionMemorySemanticEnabled:true,
  autonomousPlannerMinutes:5,autonomousPlannerDailyLimit:24,autonomousSocialAttentionDailyLimit:0,autonomousPlannerStartHour:0,autonomousPlannerEndHour:24,
  interactionRepliesEnabled:false,homeRecommendationsEnabled:false})
 const source=readFileSync(new URL('../index.js',import.meta.url),'utf8')
 const from=source.indexOf('    getLifeRecognitionContext:'),to=source.indexOf('    runOwnerChat:',from)
 assert.ok(from>0&&to>from)
 const makeAdapters=new Function('refreshCfg','cfg','accountBinding','trustedLifeAccountTag','automaticSession','lifeReflection','longTermMemory','lifeMemory','return ({'+source.slice(from,to)+'})')
 let external=0,recalled=0
 const forbidden=()=>{external++;throw Error('unexpected external execution')}
 const ledger=()=>createLifeOpportunities({stateDir:f.root,getCredential:()=>null,getAccountTag:()=>A,getThoughtScope:()=>A,now:f.now})
 const generation=1
 const round=async (answer,{mixed=false,advance=true}={})=>{
  if(advance)f.advance(f.now()+DAY)
  const store=ledger(),prompts=[],traces=createLifeDecisionTrace({dataDir:f.root,getAccountTag:()=>A,now:f.now})
  const adapters=makeAdapters(()=>{},cfg,{generation:()=>generation,status:()=>({blocked:false})},()=>A,{current:()=>true},f.reflection,f.memory,f.g)
  const planner=createAutonomousPlanner({dataDir:f.root,getConfig:()=>cfg,now:f.now,getTodos:()=>[],getLifeAccountTag:()=>A,getLifeAccountGeneration:()=>generation,
   getOwnerChatReadiness:()=>mixed?{eligible:true,mainAvailable:true,idleEligible:true,idleSourceKey:'test-idle'}:{eligible:false},
   getLifeVoice:()=> '同一角色语境',getRetainedThoughts:s=>store.retainedThoughts(s),hasRetainedThoughts:s=>store.hasRetainedThoughts(s),updateRetainedThoughts:r=>store.updateThoughts(r),
   ...adapters, getLifeOwnerExpressionRecall:async()=>{recalled++;return null},runOwnerChat:forbidden,executeRead:forbidden,updateTodo:forbidden,reflect:forbidden,runLifeCapability:forbidden,
   beginDecisionTrace:args=>traces.begin(args),invokeModel:async prompt=>{prompts.push(prompt);return JSON.stringify(answer(prompt,prompts.length))}})
  const receipt=await planner.tick()
  return {receipt,prompts,trace:traces.list().runs[0],adapters}
 }
 const first=await round(p=>{
  assert.ok(p.includes(insight));assert.ok(!p.includes(thought))
  return {action:'skip',intention_updates:[{op:'retain',text:thought}]}
 },{mixed:true,advance:false})
 assert.equal(first.receipt.result,'voluntary-rest',JSON.stringify(first.receipt));assert.equal(first.receipt.thoughtReceipt.status,'saved');assert.equal(first.prompts.length,1)
 const saved=ledger().retainedThoughts(A)[0];assert.equal(saved.text,thought)
 const second=await round((p,step)=>{
  if(step===1){assert.ok(p.includes(insight));assert.ok(p.includes(thought)&&p.includes(saved.id));return {action:'consider_inner_life',deepen_inner_life:true}}
  assert.ok(p.includes(insight)&&p.includes(thought)&&p.includes(saved.id)&&p.includes(original.id))
  assert.match(p,/【可重新考虑的主观认识】/)
  assert.match(p,/不改变原证据/)
  assert.match(p,/自己的经历、感受、念头与主观认识可以自然联系/)
  return {action:'consider_inner_life',recognition_update:{op:'revise',id:original.id,text:revised}}
 },{mixed:true})
 assert.equal(second.receipt.result,'inner-life-considered',JSON.stringify(second.receipt));assert.equal(second.prompts.length,2)
 assert.ok(second.trace.steps.some(s=>s.kind==='recognition-update'&&s.code==='recorded'))
 const updated=f.memory.activeRecognitions()[0]
 assert.equal(updated.id,original.id);assert.equal(updated.text,revised);assert.equal(updated.activationAnchor,original.activationAnchor);assert.deepEqual(updated.evidenceKeys,original.evidenceKeys)
 assert.deepEqual(ledger().retainedThoughts(A),[saved]);assert.deepEqual(f.rows(),originalEpisodes)
 assert.equal(second.adapters.getLifeReflectionContext({accountTag:A}),null)
 assert.equal(second.adapters.getLifeRecognitionContext({accountTag:A,limit:2}),null)
 assert.ok(!f.memory.activeMemories().some(r=>r.id===original.id))
 f.reopen()
 // An ordinary decision after restart sees its own retained thought, but
 // cannot use the privately revised recognition outside the private branch.
 const later=await round(p=>{
  for(const text of [insight,revised,original.id])assert.ok(!p.includes(text));assert.ok(p.includes(thought)&&p.includes(saved.id))
  return {action:'skip'}
 },{mixed:true})
 assert.equal(later.receipt.result,'voluntary-rest');assert.equal(later.prompts.length,1)
 // The original unprompted quiet window can reconsider the same recognition
 // and thought. Neither requires an update; no action arises from recalling.
 const quiet=await round(p=>{
  assert.ok(p.includes(revised)&&p.includes(thought)&&p.includes(original.id)&&p.includes(saved.id))
  assert.match(p,/不改变原证据/)
  return {action:'consider_inner_life'}
 })
 assert.equal(quiet.receipt.result,'inner-life-considered');assert.equal(quiet.prompts.length,1)
 assert.equal(f.memory.activeRecognitions()[0].text,revised)
 // A temporary future-facing thought may itself change independently of
 // the already revised recognition, without turning into a TODO or action.
 const thoughtRevision=await round(p=>{
  assert.ok(p.includes(revised)&&p.includes(thought)&&p.includes(saved.id))
  return {action:'consider_inner_life',intention_updates:[{op:'revise',id:saved.id,text:nextThought}]}
 })
 assert.equal(thoughtRevision.receipt.result,'inner-life-considered')
 assert.equal(thoughtRevision.receipt.thoughtReceipt.status,'saved')
 const newThought=ledger().retainedThoughts(A)[0]
 assert.equal(newThought.id,saved.id);assert.equal(newThought.createdAt,saved.createdAt);assert.equal(newThought.text,nextThought)
 assert.equal(f.memory.activeRecognitions()[0].text,revised)
 const release=await round(p=>{
  assert.ok(p.includes(revised)&&p.includes(nextThought)&&!p.includes(thought))
  return {action:'consider_inner_life',recognition_update:{op:'release',id:original.id}}
 })
 assert.equal(release.receipt.result,'inner-life-considered');assert.equal(release.prompts.length,1)
 assert.ok(release.trace.steps.some(s=>s.kind==='recognition-update'&&s.code==='recorded'))
 assert.deepEqual(f.memory.activeRecognitions(),[])
 assert.deepEqual(ledger().retainedThoughts(A),[newThought]);assert.deepEqual(f.rows(),originalEpisodes)
 assert.equal(external,0);assert.equal(recalled,0);assert.equal(f.calls,reflectionCalls)
 for(const run of [first,second,later,quiet,thoughtRevision,release])for(const text of [thought,insight,revised,nextThought,saved.id,original.id])assert.ok(!JSON.stringify(run.trace).includes(text))
})

for(const engine of ['json','sqlite'])test(engine+' private recognition selection shares two live slots by original review time, never public quota or revision time',async t=>{
 const f=setup(t,engine,{realMemory:true})
 const texts=['我愿意在独特的手工劳动中留意耐心','我发现分辨不同观点能帮助理解交流','我发现熟悉的学习过程也能唤起新的好奇','我体会到尝试陌生方法也能带来启发']
 const restricted=['我愿意给缓慢完成的事情更多空间','我想把好奇保留在不急于得到结论的观察中']
 const cfg=Object.assign(f.conf,{lifeAgentMode:'active',autonomousPlannerEnabled:true,mainSessionMemorySemanticEnabled:true,
  autonomousPlannerMinutes:5,autonomousPlannerDailyLimit:24,autonomousSocialAttentionDailyLimit:0,autonomousPlannerStartHour:0,autonomousPlannerEndHour:24,
  interactionRepliesEnabled:false,homeRecommendationsEnabled:false})
 const src=readFileSync(new URL('../index.js',import.meta.url),'utf8'),from=src.indexOf('    getLifeRecognitionContext:'),to=src.indexOf('    runOwnerChat:',from)
 const build=new Function('refreshCfg','cfg','accountBinding','trustedLifeAccountTag','automaticSession','lifeReflection','longTermMemory','lifeMemory','return ({'+src.slice(from,to)+'})')
 let account=A,generation=1
 const adapters=()=>build(()=>{},cfg,{generation:()=>generation,status:()=>({blocked:false})},()=>account,{current:()=>true},f.reflection,f.memory,f.g)
 const stored=[]
 for(let i=0;i<texts.length;i++){
  f.advance(T+i*DAY)
  const insight=texts[i]
  f.reply(async prompt=>{const row=candidatesFrom(prompt)[0];return {memories:[{candidate_ids:[row.id],kind:'recognition',insight,evidence_quote:'讨论如何练习绘画',retention_reason:'这样的认识值得在日常观察中记住'}]}})
  const settled=await f.run();assert.equal(settled.ok,true)
  const row=f.memory.activeRecognitions().find(r=>r.text===insight);assert.ok(row,JSON.stringify(settled));stored.push(row)
  if(i===0){
   const context=adapters().getLifePrivateRecognitionContexts({accountTag:A}).publicReflections
   assert.equal(context.updateRecognition({op:'revise',id:row.id,text:restricted[0]},()=>true).ok,true)
  }
 }
 const raw=ids=>f.reflection.privateInsightContext({getMemories:f.memory.activeMemories,getRecognitions:f.memory.activeRecognitions,ids})
 assert.deepEqual(raw().map(r=>r.id),[stored[3].id,stored[2].id])
 f.advance(T+4*DAY)
 const last=adapters().getLifePrivateRecognitionContexts({accountTag:A})
 assert.equal(last.publicReflections.updateRecognition({op:'revise',id:stored[2].id,text:restricted[1]},()=>true).ok,true)
 assert.equal(last.publicReflections.isCurrent(),false,'old offered proof cannot be reused after legitimate private revision')
 const evidenceReads=t.mock.method(f.g,'reflectionEvidence')
 const selected=raw();assert.deepEqual(selected.map(r=>r.id),[stored[3].id,stored[2].id])
 assert.equal(evidenceReads.mock.callCount(),1,'both private lanes resolve against one live evidence snapshot')
 evidenceReads.mock.restore()
 assert.deepEqual(raw(selected.map(r=>r.id)),selected)
 const before=adapters(),privateView=before.getLifePrivateRecognitionContexts({accountTag:A})
 assert.deepEqual(privateView.publicReflections.rows.map(r=>r.insight),[texts[3]])
 assert.deepEqual(privateView.subjectiveRecognitions.rows.map(r=>r.insight),[restricted[1]])
 assert.deepEqual(before.getLifeReflectionContext({accountTag:A}).rows.map(r=>r.insight),[texts[3],texts[1]])
 assert.equal(before.getLifeRecognitionContext({accountTag:A,limit:2}),null)
 let privateReads=0,external=0
 const forbidden=()=>{external++;throw Error('unexpected outside choice')}
 for(const mixed of [false,true]){
  f.advance(f.now()+DAY)
  const prompts=[],adapter=adapters(),store=createLifeOpportunities({stateDir:f.root,getCredential:()=>null,getAccountTag:()=>A,getThoughtScope:()=>A,now:f.now})
  const planner=createAutonomousPlanner({dataDir:f.root,getConfig:()=>cfg,now:f.now,getTodos:()=>[],getLifeAccountTag:()=>A,getLifeAccountGeneration:()=>generation,
   getOwnerChatReadiness:()=>mixed?{eligible:true,mainAvailable:true,idleEligible:true,idleSourceKey:'test-idle'}:{eligible:false},
   ...adapter,getLifePrivateRecognitionContexts:r=>{privateReads++;return adapter.getLifePrivateRecognitionContexts(r)},
   getRetainedThoughts:s=>store.retainedThoughts(s),hasRetainedThoughts:s=>store.hasRetainedThoughts(s),updateRetainedThoughts:r=>store.updateThoughts(r),
   runOwnerChat:forbidden,executeRead:forbidden,updateTodo:forbidden,reflect:forbidden,
   invokeModel:async p=>{prompts.push(p);return JSON.stringify({action:'consider_inner_life',...(mixed&&prompts.length===1?{deepen_inner_life:true}:{})})}})
  const result=await planner.tick();assert.equal(result.result,'inner-life-considered',JSON.stringify(result));assert.equal(prompts.length,mixed?2:1)
  if(mixed){
   assert.ok(prompts[0].includes(texts[3])&&prompts[0].includes(texts[1]))
   for(const p of restricted)assert.ok(!prompts[0].includes(p))
  }
  const inner=prompts.at(-1);assert.ok(inner.includes(texts[3])&&inner.includes(restricted[1]))
  for(const p of [restricted[0],texts[0],texts[1],texts[2],'selectionAt','sourceIds','proof'])assert.ok(!inner.includes(p),p)
 }
 assert.equal(privateReads,2);assert.equal(external,0)
 // Loss of the exact original evidence invalidates the selected snapshot.
 const proof=f.reflection.list('all').find(r=>stored[2].evidenceKeys.includes(r.id));assert.ok(proof)
 // Use the actual evidence gateway to resolve the underlying episode ID.
 const evidence=f.g.reflectionEvidence([proof.key],{visibility:'public-event'})[0];assert.ok(evidence)
 f.replace(f.rows().filter(r=>r.id!==evidence.id))
 assert.equal(privateView.subjectiveRecognitions.isCurrent(),false)
 assert.deepEqual(raw().map(r=>r.id),[stored[3].id,stored[1].id])
 assert.equal(privateView.subjectiveRecognitions.updateRecognition({op:'release',id:stored[2].id},()=>true).ok,false)
 const live=adapters().getLifePrivateRecognitionContexts({accountTag:A});assert.ok(live)
 account=B;generation++;f.switchAccount(B)
 assert.equal(live.publicReflections.isCurrent(),false)
 assert.equal(adapters().getLifePrivateRecognitionContexts({accountTag:A}),null)
})

for(const engine of ['json','sqlite'])for(const mode of ['faded','restricted'])test(engine+' ordinary Episode sees settled recognition in its new live stage: '+mode,async t=>{
 const f=setup(t,engine,{realMemory:true}),insight='我体会到安静观察也能带来细微的乐趣'
 f.reply(async prompt=>{const row=candidatesFrom(prompt)[0];return {memories:[{candidate_ids:[row.id],kind:'recognition',insight,evidence_quote:'讨论如何练习绘画',retention_reason:'这样的认识值得在日常观察中记住'}]}})
 assert.equal((await f.run()).ok,true)
 const revised='我现在更愿意慢慢体会，也允许自己改变看法'
 const saved=f.reflection.publicInsightContext({getMemories:f.memory.activeMemories})[0]
 assert.ok(saved)
 const source=f.rows().find(e=>e.id===saved.sourceIds[0]),due=f.atStage(source,'fuzzy')
 f.advance(due-100)
 f.g.decay()
 assert.equal(f.reflection.publicInsightContext({getMemories:f.memory.activeMemories})[0]?.insight,insight)
 const cfg=Object.assign(f.conf,{lifeAgentMode:'active',autonomousPlannerEnabled:true,mainSessionMemorySemanticEnabled:true,autonomousPlannerMinutes:5,autonomousPlannerDailyLimit:24,autonomousPlannerStartHour:0,autonomousPlannerEndHour:24,interactionRepliesEnabled:false,homeRecommendationsEnabled:false})
 const src=readFileSync(new URL('../index.js',import.meta.url),'utf8'),from=src.indexOf('    getLifeRecognitionContext:'),to=src.indexOf('    runOwnerChat:',from)
 assert.ok(from>0&&to>from)
 const adapters=new Function('refreshCfg','cfg','accountBinding','trustedLifeAccountTag','automaticSession','lifeReflection','longTermMemory','lifeMemory','return ({'+src.slice(from,to)+'})')(()=>{},cfg,{generation:()=>1,status:()=>({blocked:false})},()=>A,{current:()=>true},f.reflection,f.memory,f.g)
 const store=createLifeOpportunities({stateDir:f.root,getCredential:()=>null,getAccountTag:()=>A,getThoughtScope:()=>A,now:f.now})
 const seed=store.beginHomeDiscovery('a'.repeat(24),{ok:true,verified:true,videos:[{bvid:BV,title:'原首页候选'}]},A)
 assert.equal(seed.ok,true)
 const prompts=[]
 let transitioned=false
 const planner=createAutonomousPlanner({dataDir:f.root,getConfig:()=>cfg,now:f.now,getTodos:()=>[],getLifeAccountTag:()=>A,getLifeAccountGeneration:()=>1,
  getLifeIntentions:()=>store.continuations(),getActiveLifeIntentionReservations:()=>store.intentions({includeClosed:true,limit:20}),
  getRetainedThoughts:s=>store.retainedThoughts(s),updateRetainedThoughts:r=>store.updateThoughts(r),...adapters,
  pauseLifeExploration:(...args)=>store.pauseExploration(...args),
  // Real decay runs between two existing decisions, when the next context is assembled.
  getLifeWorldEvidence:()=>{
   if(prompts.length===1&&!transitioned){
    transitioned=true;f.advance(due);f.g.decay()
    if(mode==='restricted'){
     const row=f.reflection.recognitionContext({getMemories:f.memory.activeRecognitions})[0]
     const current=()=>f.reflection.recognitionContext({getMemories:f.memory.activeRecognitions}).some(r=>r.id===row?.id&&r.proof===row.proof)
     assert.equal(f.memory.updateRecognition({accountTag:A,id:row.id,op:'revise',text:revised,isCurrent:current}).ok,true)
    }
   }
   return {}
  },
  executeRead:async()=>({ok:false}),updateTodo:()=>({ok:false}),reflect:async()=>({ok:false}),
  invokeModel:async p=>{prompts.push(p);return JSON.stringify(prompts.length===1?{action:'resume_episode',id:seed.id,current_thought:'这次想安静看看不同的作品'}:{action:'stop',stopReasonCode:'rest'})}})
 const result=await planner.tick()
 assert.equal(result.continuation?.reason,'fish-chose-rest',JSON.stringify(result))
 assert.equal(transitioned,true)
 assert.equal(prompts.length,2)
 const initial=JSON.parse(prompts[0].split('\n').find(line=>line.startsWith('{"recentLifeEpisodes"')))
 const line=prompts[1].split('\n').find(line=>line.startsWith('【Life 当前状态与兴趣证据】'))
 const episode=JSON.parse(line.slice(line.indexOf('；{')+1))
 assert.ok(initial.recentPublicReflections?.some(row=>row.insight===insight))
 assert.equal(episode.recentPublicReflections,undefined)
 assert.equal(Boolean(episode.subjectiveRecognitions?.some(row=>row.insight===insight)),mode==='faded')
 assert.ok(!prompts[1].includes(revised))
 assert.ok(prompts[1].includes('这次想安静看看不同的作品'))
 assert.ok(!prompts[1].includes(source.text))
 assert.ok(!prompts[1].includes(saved.sourceIds[0])&&!prompts[1].includes(saved.proof))
 assert.equal(f.reflection.publicInsightContext({getMemories:f.memory.activeMemories}).length,0)
 assert.equal(f.reflection.recognitionContext({getMemories:f.memory.activeRecognitions})[0]?.insight,mode==='faded'?insight:undefined)
 if(mode==='restricted')assert.equal(f.reflection.recognitionContext({getMemories:f.memory.activeRecognitions,includeRestricted:true})[0]?.insight,revised)
 assert.equal(f.calls,1,'no additional reflection model call')
})

test('公开反思允许有依据的自然第一人称认识，实际落盘、重开、去重与空批分记',async t=>{
 const f=setup(t,'sqlite',{realMemory:true})
 const insight='我对起稿时那几根轻线有了新的看法'
 f.reply(async prompt=>{
   assert.match(prompt,/"kind":"recognition"/)
   return {memories:[{candidate_ids:[candidatesFrom(prompt)[0].id],kind:'recognition',insight,
     evidence_quote:'讨论如何练习绘画',retention_reason:'能提醒自己留心起稿和成稿的差别'}]}
 })
 assert.equal((await f.run()).created,1)
 f.reopen()
 assert.equal(f.memory.activeRecognitions()[0].text,insight)
 assert.equal((await f.run({force:true})).diagnosis,'duplicate-no-new-memory')
 f.reply(async()=>({memories:[]}))
 assert.equal((await f.run({force:true})).created,0)
 const summary=f.reflection.status().publicMemorySummary
 assert.equal(summary.created,1);assert.equal(summary.noProposal,1);assert.equal(summary.duplicates,1)
 assert.doesNotMatch(JSON.stringify(summary),/轻线|练习绘画/)
})
