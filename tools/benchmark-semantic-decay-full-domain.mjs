/** Synthetic mixed-domain workload; real gateway, coordinator, reflection,
 * DM claim and observed owner turn consumer, offline model responses only.
 * No production scheduler, real data or platform/model requests. */
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {createLifeMemoryGateway} from '../lib/life-memory-gateway.mjs'
import {createLifeReflection} from '../lib/life-reflection.mjs'
import {createLifeMemoryCoordinator} from '../lib/life-memory-coordinator.mjs'
import {createPrivateConversationExperiences,createMainSessionExperienceConsumer} from '../lib/private-conversation-experiences.mjs'
import {createMainSessionSource} from '../lib/main-session-source.mjs'
import {prepareGeneralExperience} from '../lib/life-general-experience.mjs'
import {verifiedLifeActionEvent} from '../lib/life-action-memory.mjs'
import {migrateEpisodicAuthority} from '../lib/episodic-cutover.mjs'
import {readAuthoritativeEpisodicSnapshot} from '../lib/episodic-authority.mjs'
import {expandVideoObservationGroups} from '../lib/video-memory-observation-groups.mjs'
const engine=process.argv[2]||'json',scenario=process.argv[3]||'high'
if(!['json','sqlite'].includes(engine)||!['high','low','offline','local'].includes(scenario))throw Error('usage: benchmark-semantic-decay-full-domain.mjs [json|sqlite] [high|low|offline|local]')
const DAY=86400000,T=Date.parse('2026-09-01T00:00:00Z'),tag=scenario==='local'?'':'a'.repeat(16),days=100,admissionDays=60
const root=mkdtempSync(join(tmpdir(),'semantic-full-domain-'));let clock=T,g,r,c,w,source,seq=0,n=0,permitted=true,contactEpoch=1,ownerEpoch=1
const cfg={dmOwnerUid:'789',masterEnabled:true,mainSessionMemoryEnabled:true,mainSessionReflectionAuto:true,mainSessionMemoryAutoBili:true,mainSessionMemoryHalfLifeDays:30}
const logger={warn(){}},open=()=>createLifeMemoryGateway({dataDir:root,now:()=>clock,getAccountTag:()=>tag,getConfig:()=>cfg,getRelationship:()=>({stage:'friend'}),logger})
const scope=(visibility,subjectUid)=>{const epoch=contactEpoch;return {scopes:[{visibility,accountTag:tag,...(subjectUid?{subjectUid}:{})}],canAdopt:()=>permitted&&epoch===contactEpoch}}
const offer=(s,args)=>{const o=g.prepareSemanticDecay({...s,isCurrent:args.isCurrent,maxChars:args.maxChars});return {...o,accept:value=>g.acceptSemanticDecay(o,value)}}
const modelStats={},domainStats={},adjacent={clear:'fuzzy',fuzzy:'trace'},summaries=new Set(['我还记得自己接触过手工创作的学习过程','我隐约记得曾有一次探索和学习的体验','我记得曾有过一次平台互动'])
const model=(route,normal,prompt)=>{const m=prompt.match(/<decay_data>(.*?)<\/decay_data>/s),rows=m?JSON.parse(m[1]):[],st=modelStats[route]??={calls:0,withOffer:0,offered:0,outputChars:0,modelReturned:0};st.calls++;if(rows.length)st.withOffer++;st.offered+=rows.length
 if(scenario==='offline')throw Error('synthetic unavailable model')
 const values=[...summaries],decay_candidates=rows.map(e=>({ref:e.ref,summary:e.kind==='action'?values[2]:values[e.target==='fuzzy'?0:1]}));st.outputChars+=JSON.stringify(decay_candidates).length;st.modelReturned++;return JSON.stringify({...normal,decay_candidates})}
const snapshot=()=>new Map(expandVideoObservationGroups(readAuthoritativeEpisodicSnapshot(join(root,'life-memory','episodic.json')).snapshot?.episodes||[]).map(e=>[e.id,e]))
const measure=()=>{const before=snapshot();g.decay();for(const [id,e] of snapshot()){const prev=before.get(id);if(!prev||adjacent[prev.stage]!==e.stage)continue;const key=e.visibility+':'+e.kind,st=domainStats[key]??={transitions:0,applied:0};st.transitions++;if(summaries.has(e.text))st.applied++}}
const session={id:'main',seq:10},listeners=new Set(),agent={id:'session-main',session,ctx:{on(_name,fn){listeners.add(fn);return ()=>listeners.delete(fn)}}}
const send=(type,data,surfaceOp)=>{const e={type,data,seq:session.seq++,time:clock,...(surfaceOp?{surfaceOp}:{})};for(const f of listeners)f(session,e)}
function ownerTurn(){const id=++seq,u={id:'u'+id,role:'user',source:{kind:'user'},content:[{type:'text',text:'今天一起探讨了手工创作的练习方法'}]},a={id:'a'+id,role:'assistant',source:{kind:'model'},content:[{type:'text',text:'我认真理解了逐渐掌握技能的过程'}]};send('turn/start',{turn:id});send('user/message',u,'append');send('step/start',{turn:id,step:1});send('assistant/message',{turn:id,step:1,message:a},'append');send('turn/end',{turn:id,reason:{kind:'completed'}});session.deriveMessages=()=>[u,a]}
function events(){const i=++n,bvid='BV'+String(i).padStart(10,'0'),base={accountTag:tag,at:clock},general=prepareGeneralExperience({...base,memoryKind:'learning',eventId:'bench-owner-'+i,sourceText:'本次自报学习经历',semanticSummary:'我认真整理手工创作学习笔记并理解耐心练习的重要性',importance:.65});if(!tag)return [general]
 const watch=(kind,source)=>({...base,bvid:'BV'+String(i*2+(kind==='pub'?0:1)).padStart(10,'0'),key:'bench-watch-'+kind+'-'+i,kind:'watch',title:'木制飞鸟雕刻练习',experience:{metadata:true,source,evidenceSchema:'life-video-evidence/v1',vision:true,visualReceipt:{source:'decoded-public-video',frameCount:3},visualSceneNotes:['用木材雕刻飞鸟的翅膀并打磨边缘。']}})
 const priv=(uid,j)=>({...base,kind:'private-social',key:'private:'+(uid==='owner'?'owner-dm':'friend-dm')+':'+String(i*10+j).padStart(20,'0'),source:uid==='owner'?'owner-dm':'friend-dm',visibility:uid==='owner'?'owner-private':'friend-private',subjectUid:uid,sensitivity:'low',privacyReviewed:true,text:'我记得曾和对方讨论手工创作以及逐渐成形的具体方法和学习过程'})
 return [general,watch('pub','bili-life'),watch('owner','main-session'),{...base,bvid,kind:'comment',key:'bench-comment-'+i,text:'讨论木材雕刻的练习方法和过程'},{...base,bvid,kind:'social',actorUid:'1234',key:'social:1234:'+bvid+':5678',text:'讨论木材雕刻的练习方法和过程'},priv('123',1),priv('456',2),priv('owner',3),verifiedLifeActionEvent({...base,verified:true,action:'video_like',bvid,title:'木雕创作的练习',sourceId:'like-'+i}),verifiedLifeActionEvent({...base,verified:true,action:'video_collect',bvid,sourceId:'collect-'+i,visibility:'private-session'}),verifiedLifeActionEvent({...base,verified:true,action:'dm_reply',sourceId:'dm-reply-'+i})]}
try{
 g=open();if(engine==='sqlite'){g.close();assert.equal(migrateEpisodicAuthority({dataDir:root,checkExclusive:()=>true}).ok,true);g=open()}
 r=createLifeReflection({dataDir:root,now:()=>clock,getAccountTag:()=>tag,getAccountEpoch:()=>1,getConfig:()=>cfg,memoryGateway:g,preparePrivateDecayScope:({visibility,subjectUid})=>scope(visibility,subjectUid),commitMemories:()=>({ok:true,added:0,rows:[]}),invokeModel:async prompt=>model(prompt.includes('私密经历')?'private-reflection':'public-reflection',{memories:[]},prompt),logger})
 c=createLifeMemoryCoordinator({dataDir:root,memoryGateway:g,lifeReflection:r,getAccountTag:()=>tag,getAccountEpoch:()=>1,now:()=>clock,logger})
 w=createPrivateConversationExperiences({dataDir:root,getAccountTag:()=>tag,getAccountEpoch:()=>1,now:()=>clock,getConfig:()=>cfg,recordEvents:c.recordEvents,prepareDecay:args=>offer(scope(args.role==='owner'?'owner-private':'friend-private',args.role==='owner'?'owner':args.uid),args),invokeModel:async prompt=>model('dm-extraction',{experiences:[]},prompt),logger})
 source=createMainSessionSource({getPolicy:()=>({id:'main',allowed:true,revision:1,epoch:ownerEpoch,accountTag:tag}),getAgent:()=>agent});source.refresh()
 const consumer=createMainSessionExperienceConsumer({source,prepareDecay:args=>{const epoch=ownerEpoch;return offer({scopes:[{visibility:'private-session',accountTag:tag},...(tag?[{visibility:'private-action',accountTag:tag}]:[])],canAdopt:()=>epoch===ownerEpoch},args)},invokeModel:async prompt=>model(tag?'owner-extraction':'local-owner-extraction',{experiences:[]},prompt),remember:()=>assert.fail('no new extracted fact'),logger})
 for(let day=0;day<days;day++)for(let half=0;half<2;half++){
  clock=T+(day+half/2)*DAY;measure()
  if(day===50&&half===0){contactEpoch++;ownerEpoch++;source.refresh();g.clearSemanticDecay()} // synthetic policy generation change, no source resurrection
  const active=day<admissionDays&&(scenario==='low'?day%3===0:true)&&half===0
  if(active){const batch=events();assert.ok(batch.every(Boolean));const result=await c.recordEvents(batch,{reflect:true});assert.equal(result.ok,true);ownerTurn();await consumer.tick();if(tag){const uid=['123','456','789'][n%3],role=uid==='789'?'owner':'friend';await w.observe({uid,role,eventId:'bench-dm-'+day,text:'今天聊一聊手工创作的练习方法',at:clock});await w.markSettled({uid,role});await w.tick()}}
  if(tag&&r.status().canAutoReflect)await r.reflect({force:false})
 }
 console.log(JSON.stringify({engine,scenario,days,admissionDays,admissionBatches:n,modelStats,domainStats,metrics:g.status().semanticDecay},null,2))
}finally{await w?.closeAndWait();source?.stop();c?.stop();r?.stop();g?.close();rmSync(root,{recursive:true,force:true})}
