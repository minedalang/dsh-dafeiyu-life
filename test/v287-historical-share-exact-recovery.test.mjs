import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,mkdirSync,writeFileSync,readFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {createRequire} from 'node:module'
import {createHash} from 'node:crypto'
import {createLifeMemoryGateway} from '../lib/life-memory-gateway.mjs'
import {createCandidateEpisodicStore,EPISODIC_SQLITE_FILE,EPISODIC_SQLITE_LOCATOR} from '../lib/episodic-sqlite-migration.mjs'
import {confirmedDmLinkProofs,verifiedLifeActionEvent} from '../lib/life-action-memory.mjs'
import {createSocialIntentEngine} from '../lib/social-intentions.mjs'
import {confirmedSharePromptContext,selectedHistoricalShare} from '../lib/confirmed-video-share.mjs'
import {createInteractionBatcher} from '../lib/interaction-batch.mjs'
import {createDmAutoReply} from '../lib/dm-autoreply.mjs'
import {createOwnerDmAgent} from '../lib/owner-dm-agent.mjs'
import {lifeFactFromReceipt} from '../lib/verified-life-facts.mjs'

let DatabaseSync
try{({DatabaseSync}=createRequire(import.meta.url)('node:sqlite'))}catch{}
const A='a'.repeat(16),B='b'.repeat(16),U='12345',V='23456',T=Date.UTC(2020,0,1,12)
const bvid=i=>'BV1abc23456'+i,url=i=>'https://www.bilibili.com/video/'+bvid(i)
function fixture(t,sqlite){
 const dir=mkdtempSync(join(tmpdir(),'dsh-exact-share-'))
 let scope=A,epoch=0,clock=T,allowed=true
 if(sqlite){
  const memory=join(dir,'life-memory');mkdirSync(memory)
  const db=new DatabaseSync(join(memory,EPISODIC_SQLITE_FILE))
  try{createCandidateEpisodicStore(db).replace({version:1,episodes:[],archiveKeys:[],updatedAt:0})}finally{db.close()}
  writeFileSync(join(memory,'episodic.json'),JSON.stringify(EPISODIC_SQLITE_LOCATOR)+'\n')
 }
 const config=()=>({mainSessionMemoryEnabled:true,mainSessionMemoryHalfLifeDays:7})
 const gateway=createLifeMemoryGateway({dataDir:dir,getAccountTag:()=>scope,getConfig:config,now:()=>clock})
 const current=()=>allowed
 const read=(uid,memoryId)=>gateway.currentDeliveredVideoLinks({accountTag:scope,recipientUid:uid,isCurrent:current,memoryId})
 const engine=createSocialIntentEngine({dataDir:dir,getConfig:config,getAccountScope:()=>scope,getAccountGeneration:()=>epoch,
  now:()=>clock,invokeModel:()=>assert.fail('no additional model call'),sendMessage:()=>assert.fail('no platform write'),
  inspectLiveShare:(event,uid)=>gateway.inspectConfirmedShare({event,recipientUid:uid,isCurrent:current}),readDeliveredLinks:read})
 const add=(i,{uid=U,receiptId='physical-'+i}={})=>{
  clock+=1000
  const proofs=confirmedDmLinkProofs({accountTag:scope,uid,receiptId,text:url(i),at:clock})
  assert.equal(gateway.recordEvents(proofs.map(verifiedLifeActionEvent)).added,1)
  return {at:clock,digest:createHash('sha256').update(JSON.stringify([scope,uid,receiptId])).digest('hex')}
 }
 t.after(()=>{gateway.close();rmSync(dir,{recursive:true,force:true})})
 return {dir,engine,gateway,read,add,now:()=>clock,swap:s=>{scope=s;epoch++},allow:value=>allowed=value,advance:ms=>clock+=ms,
  offer:(uid=U)=>engine.recentSharedVideo({uid,text:'以前聊的那一条'})}
}
for(const sqlite of [false,true])test('exact live share survives new top-three ranking; scope, recipient and forgetting still fence it: '+(sqlite?'SQLite':'JSON'),
 {skip:sqlite&&!DatabaseSync},t=>{
 const f=fixture(t,sqlite)
 f.add(1)
 const original=f.offer(),id=original.items[0].id
 assert.equal(selectedHistoricalShare(original,id).url,url(1))
 f.add(2);f.add(3);f.add(4)
 assert.equal(f.offer().items.some(x=>x.id===id),false)
 assert.equal(selectedHistoricalShare(original,id).url,url(1))
 assert.deepEqual(f.read(V,id),[]);assert.equal(f.offer(V),null)
 f.allow(false);assert.equal(selectedHistoricalShare(original,id),null);f.allow(true)
 f.swap(B);assert.equal(selectedHistoricalShare(original,id),null)
 f.swap(A);assert.equal(selectedHistoricalShare(original,id),null,'same account does not revive previous epoch')
 const fresh=f.offer(),freshId=fresh.items[0].id
 f.advance(30*86400000)
 assert.equal(selectedHistoricalShare(fresh,freshId),null,'non-clear source fails within the offer age limit')
 f.advance(90*86400000);f.gateway.decay()
 assert.equal(f.gateway.decay().data.episodes.find(e=>e.id===freshId).stage,'forgotten')
 assert.equal(selectedHistoricalShare(fresh,freshId),null)
 f.add(4,{receiptId:'different-new-receipt'})
 assert.equal(selectedHistoricalShare(fresh,freshId),null,'same BV with a new receipt cannot revive forgotten ID')
})

test('offered recommendation retains the exact ledger receipt, not an independent matching direct link',t=>{
 const f=fixture(t,false),{at,digest}=f.add(1)
 const ledger=join(f.dir,'social-intentions.json')
 const item={id:'recommendation-original',uid:U,accountTag:A,bvid:bvid(1),title:'原推荐',type:'interest-share',status:'sent',
  sentAt:at,text:url(1),receiptDigest:digest,physicalLinkFact:true}
 const receipt={id:item.id,uid:U,accountTag:A,at,receiptDigest:digest}
 writeFileSync(ledger,JSON.stringify({version:1,items:[item],sent:[receipt]}))
 const share=f.offer(),id=share.items[0].id
 assert.equal(share.items[0].title,'原推荐')
 f.add(2);f.add(3);f.add(4)
 assert.equal(selectedHistoricalShare(share,id).title,'原推荐')
 writeFileSync(ledger,JSON.stringify({version:1,items:[item],sent:[]}))
 assert.equal(selectedHistoricalShare(share,id),null,'no original sent index; direct fact is not a replacement for this offer')
 assert.equal(f.read(U,id).length,1,'individual direct link fact still exists')
})

test('ordinary DM generation and production pre-send facts keep the selected exact link after new shares',async t=>{
 const f=fixture(t,false);f.add(1)
 let incoming=[],sent=[],generated,calls=0
 const batcher=createInteractionBatcher({delayMs:1,getPersona:()=> '鱼鱼',now:f.now,invoke:async()=>{
  calls++
  return JSON.stringify({items:[{id:'0',action:'reply',messages:[url(1)],sharedVideoChoiceId:offered.items[0].id}]})
 },logger:{warn(){}}})
 t.after(()=>batcher.stop())
 let offered
 const dm=createDmAutoReply({dataDir:f.dir,selfUid:'999',now:f.now,
  getConfig:()=>({enabled:true,whitelist:[U],ownerUid:U,whitelistCooldownSeconds:0,p6Enabled:true,p6MaxBubbles:1,historyLimit:15}),
  fetchIncoming:async()=>incoming,
  getVerifiedFacts:({uid})=>f.read(uid).map(row=>lifeFactFromReceipt({type:'video_selected',operation:'public-video-selection',ok:true,sourceId:'shared:'+row.id,at:f.now(),bvid:row.bvid,scope:'recipient-private',uid,channel:'dm'})),
  generateReply:async()=>{offered=f.offer();generated=await batcher.generate({kind:'dm',uid:U,role:'owner',text:'之前那条是什么？',trigger:'incoming',socialAutonomy:true,canSkip:true,verifiedSharedVideoContext:confirmedSharePromptContext(offered),sharedVideoEvidence:offered});
   f.add(2);f.add(3);f.add(4);assert.equal(f.offer().items.some(x=>x.id===offered.items[0].id),false);return generated},
  send:async({text,validateRevisit})=>{assert.equal(validateRevisit(),true);sent.push(text);return {ok:true,receiptId:'synthetic-reply'}},
  logger:{warn(){},error(){}}})
 await dm.poll()
 incoming=[{incoming:true,senderUid:U,messageId:'synthetic-inbound',timestampMs:f.now(),text:'之前那条是什么？'}]
 const result=await dm.poll()
 assert.equal(calls,1);assert.equal(result.sent,1,JSON.stringify(result));assert.deepEqual(sent,[url(1)])
 assert.equal(generated.historicalShareFact({uid:V}),null)
 assert.equal(generated.historicalShareFact({uid:U}).bvid,bvid(1))
 f.swap(B);f.swap(A)
 assert.equal(generated.validateRevisit(),false);assert.equal(generated.historicalShareFact({uid:U}),null)
})

test('owner DM uses original selected receipt through final validation after new shares',async t=>{
 const f=fixture(t,false);f.add(1)
 let sent=[],offered,calls=0
 const agent=createOwnerDmAgent({dataDir:f.dir,now:f.now,getConfig:()=>({masterEnabled:true,dmWatch:true,ownerDmAgentEnabled:true,dmOwnerUid:U}),
  getSharedVideo:()=>offered=f.offer(),
  invokeModel:async()=>{calls++;f.add(2);f.add(3);f.add(4);return JSON.stringify({action:'reply',text:url(1),sharedVideoChoiceId:offered.items[0].id})},
  executeRead:async()=>assert.fail('no extra reads'),executeWrite:async()=>assert.fail('no tool writes'),
  send:async({text})=>{sent.push(text);return {ok:true,receiptId:'owner-reply'}}})
 agent.primeInbox([])
 const result=await agent.processMessage({incoming:true,senderUid:U,messageId:'owner-inbound',timestampMs:f.now(),text:'之前那条是什么？'})
 assert.equal(result.ok,true,JSON.stringify(result));assert.equal(calls,1);assert.deepEqual(sent,[url(1)])
})
