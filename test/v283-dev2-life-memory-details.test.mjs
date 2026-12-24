import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,existsSync,readFileSync,writeFileSync,mkdirSync,utimesSync,symlinkSync,lstatSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createLifeMemoryGateway} from '../lib/life-memory-gateway.mjs'
import {createLifeReflection} from '../lib/life-reflection.mjs'
import {createMemoryRetriever,publicVisualAssociationContext} from '../lib/memory-retriever.mjs'
import {createLifeMemoryBackup,restoreLifeMemoryBackup,collectBackupFiles,createBackup,restoreBackupFiles} from '../lib/data-backup.mjs'
import {buildVideoExplorationEvent,buildFreshVideoSourceTextDetails} from '../lib/video-experience.mjs'
import {createLifeMemoryCoordinator} from '../lib/life-memory-coordinator.mjs'
import {execFile,execFileSync,spawnSync} from 'node:child_process'
import {promisify} from 'node:util'
import {createHash} from 'node:crypto'
const A='aaaaaaaaaaaaaaaa',B='bbbbbbbbbbbbbbbb',BV='BV1234567890'
const NOW=Date.parse('2026-11-18T12:00:00Z'),DAY=86_400_000
const event={kind:'watch',key:'video-explore:dev2-integration',bvid:BV,title:'已观察片段',at:NOW,accountTag:A,
 experience:{source:'bili-life',metadata:true,preview:true,vision:true,evidenceSchema:'life-video-evidence/v1',
  visualReceipt:{source:'low-resolution-preview',frameCount:2,firstAtMs:1000,lastAtMs:9000},
  visualSceneNotes:['画面里出现两个角色'],purpose:'自主探索'}}
const fragments=[{fragmentId:'frame-0001',type:'observed-scene',content:'在 1–9 秒内实际采样时出现两个人物。',certainty:'model-observation',sourceRef:'verified:observation:sample1',timeAnchorMs:[1000,9000],uncertainties:['角色身份不确定']}]
const setup=fn=>{const dir=mkdtempSync(join(tmpdir(),'dafeiyu-detail-'));let at=NOW+5000,account=A;const gateway=createLifeMemoryGateway({dataDir:dir,now:()=>at,getAccountTag:()=>account,getConfig:()=>({mainSessionMemoryHalfLifeDays:15}),
 admitMemoryDetails:({episode,sourceProof})=>sourceProof?.internalToken==='test-only'&&episode.bvid===BV,logger:{warn(){}}});
 try{gateway.recordEvents([event]);const memoryId=gateway.videoEvidenceTrace({accountTag:A,bvid:BV})[0].memoryId;fn({dir,gateway,memoryId,setTime:t=>at=t,setAccount:t=>account=t})}
 finally{gateway.close();rmSync(dir,{recursive:true,force:true})}}

test('dev.2 default production Gateway never accepts forged details, even with verified=true',()=>{
 const dir=mkdtempSync(join(tmpdir(),'dafeiyu-detail-closed-'))
 try{const gate=createLifeMemoryGateway({dataDir:dir,getAccountTag:()=>A,now:()=>NOW+5000});gate.recordEvents([event]);const id=gate.videoEvidenceTrace({accountTag:A,bvid:BV})[0].memoryId
  assert.equal(gate.attachMemoryDetails({memoryId:id,accountTag:A,fragments,verified:true}).reason,'source-not-admitted')
  assert.equal(gate.memoryDetailInfo({memoryId:id,accountTag:A}).available,false);gate.close()
 }finally{rmSync(dir,{recursive:true,force:true})}
})

test('detail attachment stores actual bounded fragments, honors read budget and never changes summary',()=>setup(({gateway,memoryId})=>{
 const sourceProof={internalToken:'test-only'}
 assert.equal(gateway.attachMemoryDetails({memoryId,accountTag:A,fragments,sourceProof}).ok,true)
 assert.equal(gateway.memoryDetailInfo({memoryId,accountTag:A}).available,true)
 const result=gateway.expandMemoryDetail({memoryId,accountTag:A,maxBytes:4096})
 assert.equal(result.ok,true);assert.equal(result.totalFragments,1);assert.match(result.fragments[0].content,/两个人物/)
 assert.equal(gateway.videoEvidenceTrace({accountTag:A,bvid:BV})[0].detailStorage,'available')
 assert.equal(gateway.expandMemoryDetail({memoryId,accountTag:B}).reason,'memory-unavailable')
 assert.equal(gateway.attachMemoryDetails({memoryId,accountTag:B,fragments,sourceProof}).reason,'memory-unavailable')
 assert.equal(gateway.expandMemoryDetail({memoryId:'../../../archive',accountTag:A}).reason,'memory-unavailable')
 assert.equal(gateway.status().details.attachments,1)
}))

test('native detail receipt binds actual source metadata, but permits an unrelated appended fragment',()=>setup(({gateway,memoryId})=>{
 const sourceProof={internalToken:'test-only'}
 assert.equal(gateway.attachMemoryDetails({memoryId,accountTag:A,fragments,sourceProof}).ok,true)
 const opts={bvid:BV,accountTag:A,withReceipt:true},prior=gateway.recallVideoDetails(opts)
 assert.equal(prior.ok,true);assert.equal(prior.validateRecall(),true)
 assert.equal(Object.getOwnPropertyDescriptor(prior,'validateRecall').enumerable,false)
 assert.equal(gateway.attachMemoryDetails({memoryId,accountTag:A,sourceProof,fragments:[{...fragments[0],fragmentId:'frame-0002',sourceRef:'verified:observation:sample2',content:'新的独立画面。'}]}).ok,true)
 assert.equal(prior.validateRecall(),true,'an unrelated append is not a revision of the original delivered source')
 const snapshot=JSON.parse(readFileSync(gateway.file,'utf8')),row=snapshot.episodes.find(e=>e.id===memoryId)
 row.visualMemo.source='decoded-public-video'
 writeFileSync(gateway.file,JSON.stringify(snapshot))
 const fresh=gateway.recallVideoDetails(opts)
 assert.equal(fresh.ok,true);assert.equal(fresh.sources[0].source,'decoded-public-video')
 assert.deepEqual(fresh.fragments[0],prior.fragments[0])
 assert.equal(prior.validateRecall(),false,'same fragment bytes from a different source projection are stale')
 assert.equal(fresh.validateRecall(),true)
}))

test('oversize, no timestamps and duplicate IDs do not enter deep details',()=>setup(({gateway,memoryId})=>{
 const sourceProof={internalToken:'test-only'}
 for(const invalid of [[{...fragments[0],content:'x'.repeat(34*1024)}], [{...fragments[0],timeAnchorMs:undefined}], [...fragments,...fragments]]){
  assert.equal(gateway.attachMemoryDetails({memoryId,accountTag:A,fragments:invalid,sourceProof}).ok,false)
 }
 assert.equal(gateway.memoryDetailInfo({memoryId,accountTag:A}).available,false)
}))

test('clear to fuzzy revokes detail before any future read, persists irreversible tombstone outside life-memory backup',()=>setup(({dir,gateway,memoryId,setTime})=>{
 assert.equal(gateway.attachMemoryDetails({memoryId,accountTag:A,fragments,sourceProof:{internalToken:'test-only'}}).ok,true)
 setTime(NOW+14*DAY)
 assert.equal(gateway.expandMemoryDetail({memoryId,accountTag:A}).reason,'memory-unavailable')
 const doc=JSON.parse(readFileSync(join(dir,'detail-protection','revocations-v1.json'),'utf8'))
 assert.ok(doc.ids.includes(memoryId))
 assert.equal(gateway.status().details.attachments,0)
 assert.equal(gateway.attachMemoryDetails({memoryId,accountTag:A,fragments,sourceProof:{internalToken:'test-only'}}).ok,false)
}))

test('reconciliation purges orphan details after parent replacement and does not use archives',()=>setup(({dir,gateway,memoryId})=>{
 assert.equal(gateway.attachMemoryDetails({memoryId,accountTag:A,fragments,sourceProof:{internalToken:'test-only'}}).ok,true)
 const path=join(dir,'life-memory','episodic.json')
 const data=JSON.parse(readFileSync(path,'utf8'));data.episodes=[]
 writeFileSync(path,JSON.stringify(data),'utf8')
 const result=gateway.reconcileMemoryDetails()
 assert.equal(result.ok,true)
 assert.equal(gateway.status().details.attachments,0)
 assert.equal(gateway.expandMemoryDetail({memoryId,accountTag:A}).reason,'memory-unavailable')
}))

test('standalone memory backup includes detail attachments and does not resurrect a detail after fuzzy restore',()=>setup(({dir,gateway,memoryId,setTime})=>{
 assert.equal(gateway.attachMemoryDetails({memoryId,accountTag:A,fragments,sourceProof:{internalToken:'test-only'}}).ok,true)
 const pack=createLifeMemoryBackup(dir)
 const detailKey=`life-memory/details/v1/${A}/${memoryId}.json`
 assert.ok(pack.files[detailKey])
 const destination=mkdtempSync(join(tmpdir(),'detail-backup-dest-'))
 try{
  assert.ok(restoreLifeMemoryBackup(destination,pack)>0)
  const restored=createLifeMemoryGateway({dataDir:destination,getAccountTag:()=>A,now:()=>NOW+5000})
  assert.equal(restored.expandMemoryDetail({memoryId,accountTag:A}).ok,true)
  restored.close()
  // The current source forgets after the backup was created.
  setTime(NOW+14*DAY)
  assert.equal(gateway.expandMemoryDetail({memoryId,accountTag:A}).ok,false)
  // An older snapshot must not revive details on the same device.
  restoreLifeMemoryBackup(dir,pack)
  assert.equal(gateway.expandMemoryDetail({memoryId,accountTag:A}).ok,false)
  assert.equal(gateway.status().details.attachments,0)
 }finally{rmSync(destination,{recursive:true,force:true})}
}))


test('owner recall retains bounded subtitle and five public-comment excerpts as source text, never visual proof',()=>setup(({gateway,memoryId})=>{
 const info={ok:true,bvid:BV,title:'测试视频',duration:300}
 const subtitle={bvid:BV,text:'字幕原文：角色先停顿，然后解释了自己的想法。'}
 const comments={bvid:BV,comments:Array.from({length:7},(_,i)=>({content:`第${i+1}条公开评论原文。`}))}
 const sourceEvent=buildVideoExplorationEvent({bvid:BV,info,subtitle,comments,source:'bili-life',operationId:'dev2-integration',accountTag:A,at:NOW})
 assert.ok(sourceEvent)
 const sourceRef='observation:'+'a'.repeat(32)
 const sourceFragments=buildFreshVideoSourceTextDetails({bvid:BV,info,subtitle,comments,event:sourceEvent,sourceRef})
 assert.equal(sourceFragments.length,6)
 assert.equal(sourceFragments[0].type,'source-transcript')
 assert.equal(sourceFragments[0].certainty,'retrieved-source-text')
 assert.equal(sourceFragments[0].timeAnchorMs,undefined)
 assert.deepEqual(sourceFragments.slice(1).map(x=>x.ordinal),[1,2,3,4,5])
 assert.ok(sourceFragments.every(x=>x.uncertainties.some(y=>/不是画面观察/.test(y))))
 assert.equal(gateway.attachMemoryDetails({memoryId,accountTag:A,fragments:sourceFragments,sourceProof:{internalToken:'test-only'}}).ok,true)
 const shallow=JSON.stringify(gateway.recall({query:BV,maxItems:4,maxChars:3000}))
 assert.doesNotMatch(shallow,/字幕原文|第1条公开评论原文/,'source text belongs only in the owner-gated detail attachment, not shallow identity/life summaries')
 const episodic=readFileSync(join(gateway.file),'utf8')
 assert.doesNotMatch(episodic,/字幕原文|第1条公开评论原文/,'raw source text must not be copied into the shallow episode ledger')
 const publicRecall=gateway.recallVideoDetails({bvid:BV,accountTag:A,ownerSession:false})
 assert.equal(publicRecall.reason,'no-detail','public Life recall must not receive source text')
 const publicTopic=gateway.recallVideoDetails({bvid:BV,accountTag:A,ownerSession:false,visibility:'public-event',query:'字幕原文',order:'relevance'})
 assert.equal(publicTopic.reason,'no-detail','public topic sorting cannot widen source text access')
 const ownerRecall=gateway.recallVideoDetails({bvid:BV,accountTag:A,ownerSession:true})
 assert.equal(ownerRecall.ok,true,JSON.stringify(ownerRecall))
 assert.equal(ownerRecall.fragments.length,6)
 assert.match(ownerRecall.fragments[0].content,/字幕原文/)
 assert.deepEqual(ownerRecall.fragments.filter(x=>x.type==='source-comment').map(x=>x.content),comments.comments.slice(0,5).map(x=>x.content))
 assert.match(ownerRecall.sourceTextNote,/不证明完整播放/)
 assert.equal(ownerRecall.fragments.some(x=>x.timeAnchorMs),false)
}))


test('subtitle/comment source excerpts fade with their parent and an older backup cannot resurrect them',()=>setup(({dir,gateway,memoryId,setTime})=>{
 const info={ok:true,bvid:BV,title:'测试视频'}
 const subtitle={bvid:BV,text:'只在主人回忆时可读的字幕原文。'}
 const comments={bvid:BV,comments:[{content:'只在主人回忆时可读的评论原文。'}]}
 const sourceEvent=buildVideoExplorationEvent({bvid:BV,info,subtitle,comments,source:'bili-life',operationId:'dev2-integration',accountTag:A,at:NOW})
 const fragments=buildFreshVideoSourceTextDetails({bvid:BV,info,subtitle,comments,event:sourceEvent,sourceRef:'observation:'+'c'.repeat(32)})
 assert.equal(gateway.attachMemoryDetails({memoryId,accountTag:A,fragments,sourceProof:{internalToken:'test-only'}}).ok,true)
 const backup=createLifeMemoryBackup(dir)
 assert.equal(gateway.recallVideoDetails({bvid:BV,accountTag:A,ownerSession:true}).ok,true)
 setTime(NOW+14*DAY)
 assert.equal(gateway.recallVideoDetails({bvid:BV,accountTag:A,ownerSession:true}).ok,false)
 restoreLifeMemoryBackup(dir,backup)
 assert.equal(gateway.recallVideoDetails({bvid:BV,accountTag:A,ownerSession:true}).ok,false,'older backups must not restore faded source text')
}))

test('source text detail builder rejects unverified or cross-video subtitle and comment material',()=>{
 const info={ok:true,bvid:BV,title:'测试视频'}
 const event=buildVideoExplorationEvent({bvid:BV,info,source:'bili-life',operationId:'owner-source-text-02',at:NOW+100})
 assert.ok(event)
 const sourceRef='observation:'+'b'.repeat(32)
 assert.deepEqual(buildFreshVideoSourceTextDetails({bvid:BV,info,subtitle:{bvid:'BV0987654321',text:'串视频字幕'},comments:{bvid:'BV0987654321',comments:[{content:'串视频评论'}]},event,sourceRef}),[])
 assert.deepEqual(buildFreshVideoSourceTextDetails({bvid:BV,info,subtitle:{bvid:BV,error:'subtitle unavailable'},comments:{bvid:BV,error:'comments unavailable'},event,sourceRef}),[])
})

test('dev.6 verified owner focus appends deep fragments and publishes bounded shallow revisions',()=>setup(({gateway,memoryId})=>{
 const sourceProof={internalToken:'test-only'}
 assert.equal(gateway.attachMemoryDetails({memoryId,accountTag:A,fragments,sourceProof}).ok,true)
 const verified={reviewStatus:'model-observation-not-independent-semantic-proof',
  startMs:2000,endMs:8000,frameTimesMs:[2300,5500],description:'这段原视频画面出现一张写着菜单的桌面。'}
 const result=gateway.recordVerifiedFocusRevision({memoryId,accountTag:A,bvid:BV,
  sourceProof,sourceRef:'focus:'+'c'.repeat(32),review:verified})
 assert.equal(result.ok,true)
 assert.equal(result.shallowVersion,1)
 assert.equal(result.deepFragments,2,'已有深层片段必须保留')
 const memo=gateway.recall({query:BV,maxItems:4,maxChars:3000}).find(x=>x.id===memoryId)
 assert.match(memo?.summary||'',/后来在/)
 assert.match(memo?.summary||'',/未独立核实/)
 const deep=gateway.expandMemoryDetail({memoryId,accountTag:A,maxBytes:8192})
 assert.equal(deep.totalFragments,2)
 assert.ok(deep.fragments.some(x=>x.type==='focused-observation'&&x.timeAnchorMs[0]===2000))
 assert.ok(deep.fragments.some(x=>x.fragmentId==='frame-0001'))
 const updated=gateway.recordVerifiedFocusRevision({memoryId,accountTag:A,bvid:BV,
  sourceProof,sourceRef:'focus:'+'d'.repeat(32),review:{...verified,description:'画面中出现了绿色的广告牌'}})
 assert.equal(updated.shallowVersion,2)
 assert.equal(gateway.expandMemoryDetail({memoryId,accountTag:A}).totalFragments,3)
}))

test('dev.6 focus rejects unverified evidence, wrong account and forgotten parents',()=>setup(({gateway,memoryId,setTime})=>{
 const proof={internalToken:'test-only'},review={reviewStatus:'model-observation-not-independent-semantic-proof',
  startMs:1000,endMs:8000,frameTimesMs:[3000],description:'有树木的街角'}
 assert.equal(gateway.recordVerifiedFocusRevision({memoryId,accountTag:B,bvid:BV,review,sourceProof:proof,
  sourceRef:'focus:'+'c'.repeat(32)}).reason,'memory-unavailable')
 assert.equal(gateway.recordVerifiedFocusRevision({memoryId,accountTag:A,bvid:BV,review:{...review,reviewStatus:'unknown'},
  sourceProof:proof,sourceRef:'focus:'+'c'.repeat(32)}).reason,'invalid-verified-window')
 assert.equal(gateway.recordVerifiedFocusRevision({memoryId,accountTag:A,bvid:BV,review,
  sourceProof:{internalToken:'untrusted'},sourceRef:'focus:'+'c'.repeat(32)}).reason,'source-not-admitted')
 assert.equal(gateway.memoryDetailInfo({memoryId,accountTag:A}).available,false)
 setTime(NOW+14*DAY)
 assert.equal(gateway.recordVerifiedFocusRevision({memoryId,accountTag:A,bvid:BV,review,
  sourceProof:proof,sourceRef:'focus:'+'c'.repeat(32)}).reason,'memory-unavailable')
}))


test('dev.6 one-hour video focus updates both shallow and deep at a real minute-50 anchor',()=>setup(({gateway,memoryId})=>{
 const sourceProof={internalToken:'test-only'}
 const review={reviewStatus:'model-observation-not-independent-semantic-proof',
  startMs:3000000,endMs:3012000,frameTimesMs:[3000500,3006000],
  description:'50分钟附近真实解码的局部画面中看见一块蓝色标牌。'}
 const result=gateway.recordVerifiedFocusRevision({memoryId,accountTag:A,bvid:BV,
  sourceProof,sourceRef:'focus:'+'b'.repeat(32),review})
 assert.equal(result.ok,true,JSON.stringify(result))
 assert.equal(result.shallowVersion,1)
 const deep=gateway.expandMemoryDetail({memoryId,accountTag:A,maxBytes:8192})
 assert.equal(deep.totalFragments,1)
 assert.deepEqual(deep.fragments[0].timeAnchorMs,[3000000,3012000])
 assert.equal(gateway.expandMemoryDetail({memoryId,accountTag:B}).ok,false)
}))

test('progressive recall groups exact current-account BV and preserves exact episode identity',()=>setup(({gateway,memoryId,setAccount,setTime})=>{
 const sourceProof={internalToken:'test-only'}
 assert.equal(gateway.recallVideoDetails({bvid:BV,accountTag:A}).reason,'no-detail')
 assert.equal(gateway.attachMemoryDetails({memoryId,accountTag:A,fragments,sourceProof}).ok,true)
 assert.equal(gateway.recallVideoDetails({bvid:BV,accountTag:A}).fragments[0].fragmentId,'frame-0001')
 gateway.recordEvents([{...event,key:'video-explore:second-observation',at:NOW+1000}])
 const group=gateway.recallVideoDetails({bvid:BV,accountTag:A})
 assert.equal(group.ok,true);assert.equal(group.fragments.length,1);assert.equal(group.fragments[0].memoryId,memoryId)
 const second=gateway.videoEvidenceTrace({accountTag:A,bvid:BV})[0].memoryId
 assert.notEqual(second,memoryId)
 assert.equal(gateway.attachMemoryDetails({memoryId:second,accountTag:A,fragments:[{...fragments[0],fragmentId:'frame-0002',sourceRef:'verified:observation:sample2'}],sourceProof}).ok,true)
 const both=gateway.recallVideoDetails({bvid:BV,accountTag:A})
 assert.equal(both.fragments.length,2);assert.equal(both.sources.length,2)
 const rows=gateway.semanticCandidates({query:BV,limit:3200})
 assert.equal(gateway.videoRecallGroups(rows).filter(e=>e.bvid===BV).length,1)
 assert.equal(gateway.videoEvidenceTrace({accountTag:A,bvid:BV}).length,2)
 assert.equal(gateway.recallVideoDetails({bvid:BV,accountTag:A,memoryId}).ok,true)
 assert.equal(gateway.recallVideoDetails({bvid:'BV0987654321',accountTag:A,memoryId}).ok,false)
 setAccount(B);assert.equal(gateway.recallVideoDetails({bvid:BV,accountTag:A,memoryId}).ok,false)
 setAccount(A);setTime(NOW+14*DAY);assert.equal(gateway.recallVideoDetails({bvid:BV,accountTag:A,memoryId}).ok,false)
}))

 test('group recall preserves each observation lifetime; new observation cannot revive an old attachment',()=>setup(({gateway,memoryId,setTime})=>{
  const sourceProof={internalToken:'test-only'}
  assert.equal(gateway.attachMemoryDetails({memoryId,accountTag:A,fragments,sourceProof}).ok,true)
  setTime(NOW+10*DAY)
  gateway.recordEvents([{...event,key:'video-explore:later-observation',at:NOW+10*DAY}])
  const later=gateway.videoEvidenceTrace({accountTag:A,bvid:BV})[0].memoryId
  assert.equal(gateway.attachMemoryDetails({memoryId:later,accountTag:A,fragments:[{...fragments[0],fragmentId:'frame-later',sourceRef:'verified:observation:later'}],sourceProof}).ok,true)
  setTime(NOW+14*DAY)
  const grouped=gateway.recallVideoDetails({bvid:BV,accountTag:A})
  assert.equal(grouped.ok,true);assert.deepEqual(grouped.fragments.map(x=>x.memoryId),[later]);assert.equal(gateway.expandMemoryDetail({memoryId,accountTag:A}).ok,false)
 }))
 test('group recall searches past twelve new shallow-only episodes without inventing attachments',()=>setup(({gateway,memoryId})=>{
  assert.equal(gateway.attachMemoryDetails({memoryId,accountTag:A,fragments,sourceProof:{internalToken:'test-only'}}).ok,true)
  gateway.recordEvents(Array.from({length:13},(_,i)=>({...event,key:'video-explore:no-detail-'+i,at:NOW+1000+i})))
  const result=gateway.recallVideoDetails({bvid:BV,accountTag:A})
  assert.equal(result.ok,true);assert.equal(result.fragments.length,1);assert.equal(result.fragments[0].memoryId,memoryId)
 }))

// New observations use one physical shallow slot, while the individual trusted
// source identities remain valid for independent decay and reverse activation.
test('new verified same-BV observations nest under one durable shallow slot, including after restart',()=>setup(({dir,gateway,memoryId,setTime})=>{
 const proof={internalToken:'test-only'}
 assert.equal(gateway.attachMemoryDetails({memoryId,accountTag:A,fragments,sourceProof:proof}).ok,true)
 const next={...event,key:'video-explore:new-fresh-observation',at:NOW+2000,experience:{...event.experience,visualSceneNotes:['新片段中有朱红雨伞']}}
 const written=gateway.recordEvents([next]);assert.equal(written.shallowAdded,0);assert.equal(written.visualAppended,1)
 const raw=JSON.parse(readFileSync(gateway.file,'utf8'))
 assert.equal(raw.episodes.length,1);assert.equal(raw.episodes[0].id,memoryId);assert.equal(raw.episodes[0].visualObservations.length,1)
 const child=raw.episodes[0].visualObservations[0];assert.notEqual(child.id,memoryId)
 for(const key of ['bvid','kind','accountTag','visibility'])assert.ok(!Object.hasOwn(child,key))
 assert.equal(gateway.attachMemoryDetails({memoryId:child.id,accountTag:A,fragments:[{...fragments[0],fragmentId:'fresh-umbrella',content:'画面中一位行人撑着朱红色雨伞。',sourceRef:'verified:observation:fresh'}],sourceProof:proof}).ok,true)
 assert.equal(gateway.recordEvents([next]).added,0,'same operation is idempotent')
 const fresh=createLifeMemoryGateway({dataDir:dir,getAccountTag:()=>A,now:()=>NOW+5000})
 try{
  assert.equal(fresh.recall({query:BV}).length,1)
  assert.equal(fresh.recallVideoDetails({bvid:BV,accountTag:A}).fragments.length,2)
  assert.ok(fresh.visualDetailCandidates({accountTag:A}).some(x=>x.id===child.id&&x.text.includes('朱红色雨伞')))
  assert.equal(fresh.status().shallowSlots,1);assert.equal(fresh.status().nestedVisualObservations,1)
 }finally{fresh.close()}
}))

test('historical duplicate roots are not migrated or overwritten; new writes use one existing root and keep account/privacy separate',()=>setup(({gateway,memoryId})=>{
 const legacy={...event,key:'video-explore:legacy-other-root',at:NOW+1000}
 gateway.recordEvents([legacy],{migration:true})
 const before=JSON.parse(readFileSync(gateway.file,'utf8')).episodes
 assert.equal(before.length,2)
 gateway.recordEvents([{...event,key:'video-explore:new-public-source',at:NOW+2000}])
 const after=JSON.parse(readFileSync(gateway.file,'utf8')).episodes
 assert.equal(after.length,2);assert.equal(after[0].id,memoryId)
 assert.equal(after[0].visualObservations.length,1)
 const {visualObservations,...unchanged}=after[0];assert.deepEqual(unchanged,before[0]);assert.deepEqual(after[1],before[1])
 gateway.recordEvents([{...event,key:'video-explore:other-account-source',accountTag:B},{...event,key:'video-explore:private-source-one',experience:{...event.experience,source:'main-session'}},{...event,key:'video-explore:private-source-two',experience:{...event.experience,source:'main-session'}}])
 const rows=JSON.parse(readFileSync(gateway.file,'utf8')).episodes
 assert.equal(rows.length,4)
 assert.equal(rows.find(e=>e.visibility==='private-session').visualObservations.length,1)
 assert.equal(rows.find(e=>e.accountTag===B).visualObservations,undefined)
 assert.equal(gateway.videoEvidenceTrace({accountTag:A,bvid:BV,limit:12}).length,3)
 assert.equal(gateway.recall({query:BV,domain:'bili-life',role:'friend',actorUid:'123'}).length,1)
}))

test('nested evidence survives backup and the fading root is replaced without restoring old details',()=>setup(({dir,gateway,memoryId,setTime})=>{
 const proof={internalToken:'test-only'}
 assert.equal(gateway.attachMemoryDetails({memoryId,accountTag:A,fragments,sourceProof:proof}).ok,true)
 setTime(NOW+10*DAY)
 const next={...event,key:'video-explore:later-independent-source',at:NOW+10*DAY}
 gateway.recordEvents([next])
 const later=JSON.parse(readFileSync(gateway.file,'utf8')).episodes[0].visualObservations[0].id
 assert.equal(gateway.attachMemoryDetails({memoryId:later,accountTag:A,fragments:[{...fragments[0],fragmentId:'fresh-later',sourceRef:'verified:observation:later'}],sourceProof:proof}).ok,true)
 const backup=createLifeMemoryBackup(dir)
 assert.ok(backup.files[`life-memory/details/v1/${A}/${later}.json`])
 const dest=mkdtempSync(join(tmpdir(),'dafeiyu-nested-restore-'))
 try{
  restoreLifeMemoryBackup(dest,backup)
  const gate=createLifeMemoryGateway({dataDir:dest,getAccountTag:()=>A,now:()=>NOW+10*DAY})
  try{assert.equal(gate.recallVideoDetails({bvid:BV,accountTag:A}).fragments.length,2);assert.equal(gate.reconcileMemoryDetails().removed,0)}finally{gate.close()}
 }finally{rmSync(dest,{recursive:true,force:true})}
 setTime(NOW+14*DAY)
 assert.deepEqual(gateway.recallVideoDetails({bvid:BV,accountTag:A}).fragments.map(f=>f.memoryId),[later])
 let persisted=JSON.parse(readFileSync(gateway.file,'utf8')).episodes
 assert.equal(persisted.filter(e=>e.bvid===BV).length,1)
 assert.equal(persisted.find(e=>e.bvid===BV).id,later)
 restoreLifeMemoryBackup(dir,backup)
 assert.deepEqual(gateway.recallVideoDetails({bvid:BV,accountTag:A}).fragments.map(f=>f.memoryId),[later])
 assert.equal(gateway.expandMemoryDetail({memoryId,accountTag:A}).ok,false)
}))

test('expired group root rehomes fresh child under an existing clear legacy root rather than adding another BV',()=>setup(({gateway,setTime})=>{
 setTime(NOW+5*DAY)
 gateway.recordEvents([{...event,key:'video-explore:legacy-still-clear',at:NOW+5*DAY}],{migration:true})
 setTime(NOW+10*DAY)
 gateway.recordEvents([{...event,key:'video-explore:latest-clear-child',at:NOW+10*DAY}])
 setTime(NOW+14*DAY);gateway.decay()
 const rows=JSON.parse(readFileSync(gateway.file,'utf8')).episodes.filter(e=>e.bvid===BV)
 assert.equal(rows.length,1);assert.equal(rows[0].key,'video-explore:legacy-still-clear');assert.equal(rows[0].visualObservations[0].key,'video-explore:latest-clear-child')
}))


test('production event builder and coordinator do not turn reused cached visuals into another observation',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'dafeiyu-visual-cache-slot-'))
 const gate=createLifeMemoryGateway({dataDir:dir,getAccountTag:()=>A,now:()=>NOW+5000})
 try{
  let reflected=0
  const coordinator=createLifeMemoryCoordinator({dataDir:dir,memoryGateway:gate,lifeReflection:{addEvents:()=>{reflected++;return {ok:true}}},getAccountTag:()=>A,now:()=>NOW+5000})
  const build=(id,status)=>buildVideoExplorationEvent({bvid:BV,operationId:id,at:NOW,source:'bili-life',accountTag:A,
   info:{ok:true,bvid:BV,title:'真实视觉采样'},visual:{ok:true,bvid:BV,status,image_source:'B站低清预览',times:[2,8,15],description:'画面中有一个蓝色的盒子。'}})
  const first=build('fresh-observation-one','analyzed'),second=build('fresh-observation-two','analyzed'),cached=build('cached-observation-one','cached')
  assert.equal(first.visualObservationState,'fresh');assert.equal(cached.visualObservationState,'cached')
  assert.equal((await coordinator.recordEvents([first])).ok,true)
  assert.equal((await coordinator.recordEvents([second])).ok,true)
  const before=readFileSync(gate.file,'utf8');assert.equal(JSON.parse(before).episodes[0].visualObservations.length,1)
  assert.equal((await coordinator.recordEvents([cached])).skipped,'cached-visual');assert.equal(reflected,2)
  assert.equal(gate.recordEvents([cached]).added,0);assert.equal(readFileSync(gate.file,'utf8'),before)
 }finally{gate.close();rmSync(dir,{recursive:true,force:true})}
})

test('two independent processes cannot create two fresh same-account BV slots',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'dafeiyu-visual-slot-race-'))
 const gatewayUrl=new URL('../lib/life-memory-gateway.mjs',import.meta.url).href
 const execute=promisify(execFile)
 const code=`import {createLifeMemoryGateway} from ${JSON.stringify(gatewayUrl)};
 const event=JSON.parse(process.argv[2]);const dir=process.argv[1];
 for(let i=0;i<200;i++){let gate;try{gate=createLifeMemoryGateway({dataDir:dir,getAccountTag:()=>event.accountTag,now:()=>${NOW+5000}});gate.recordEvents([event]);break}catch(e){if(e.code!=='LEDGER_BUSY'||i===199)throw e;await new Promise(r=>setTimeout(r,10))}finally{gate?.close()}}`
 try{
  await Promise.all(['process-observation-one','process-observation-two'].map(id=>execute(process.execPath,['--input-type=module','-e',code,dir,JSON.stringify({...event,key:'video-explore:'+id})],{timeout:10000})))
  const gate=createLifeMemoryGateway({dataDir:dir,getAccountTag:()=>A,now:()=>NOW+5000})
  try{const raw=JSON.parse(readFileSync(gate.file,'utf8'));assert.equal(raw.episodes.length,1);assert.equal(raw.episodes[0].visualObservations.length,1);assert.equal(gate.videoEvidenceTrace({accountTag:A,bvid:BV}).length,2)}finally{gate.close()}
 }finally{rmSync(dir,{recursive:true,force:true})}
})


test('owner-only visual details use the same store, exclude public recall, survive owner backup and forget independently',()=>setup(({dir,gateway,setAccount,setTime})=>{
 const olderPortable=createBackup({root:dir,config:{}})
 const privateEvent={...event,key:'video-explore:owner-private-detail',experience:{...event.experience,source:'main-session'}}
 gateway.recordEvents([privateEvent]);const opts={accountTag:A,bvid:BV,ownerSession:true}
 const privateRow=gateway.videoEvidenceTrace(opts).find(x=>x.visibility==='private-session')
 assert.ok(privateRow);const id=privateRow.memoryId
 const part={...fragments[0],fragmentId:'private-frame-1',content:'仅主人会话记录的蓝色雨伞画面。'}
 const proof={internalToken:'test-only'}
 assert.equal(gateway.attachMemoryDetails({memoryId:id,accountTag:A,fragments:[part],sourceProof:proof}).reason,'memory-unavailable')
 assert.equal(gateway.attachMemoryDetails({memoryId:id,accountTag:A,fragments:[part],ownerSession:true,verified:true}).reason,'source-not-admitted')
 assert.equal(gateway.attachMemoryDetails({memoryId:id,accountTag:A,fragments:[part],sourceProof:proof,ownerSession:true}).ok,true)
 assert.equal(gateway.recallVideoDetails(opts).fragments[0].content,part.content)
 assert.equal(gateway.recallVideoDetails({...opts,ownerSession:false}).ok,false)
 assert.equal(gateway.expandMemoryDetail({memoryId:id,accountTag:A}).ok,false)
 assert.equal(gateway.videoEvidenceTrace({accountTag:A,memoryId:id}).length,0)
 assert.equal(gateway.visualDetailCandidates({accountTag:A,ids:[id]}).length,0)
 assert.equal(gateway.reconcileMemoryDetails().removed,0)
 setAccount(B);assert.equal(gateway.recallVideoDetails(opts).ok,false);setAccount(A)
 const detailKey=`life-memory/details/v1/${A}/${id}.json`
 assert.equal(collectBackupFiles(dir)[detailKey],undefined)
 restoreBackupFiles(dir,olderPortable)
 assert.equal(gateway.recallVideoDetails(opts).fragments[0].content,part.content,'ordinary restore must not orphan a newer local private detail')
 const pack=createLifeMemoryBackup(dir);assert.ok(pack.files[detailKey])
 const dst=mkdtempSync(join(tmpdir(),'private-detail-restore-'))
 try{restoreLifeMemoryBackup(dst,pack);const gate=createLifeMemoryGateway({dataDir:dst,getAccountTag:()=>A,now:()=>NOW+5000})
  try{assert.equal(gate.recallVideoDetails(opts).ok,true);assert.equal(gate.recallVideoDetails({...opts,ownerSession:false}).ok,false)}finally{gate.close()}
 }finally{rmSync(dst,{recursive:true,force:true})}
 setTime(NOW+14*DAY);assert.equal(gateway.recallVideoDetails(opts).ok,false);assert.equal(existsSync(join(dir,detailKey)),false)
}))


test('deep attachment lock reclaims a proven dead PID but refuses live and legacy locks',t=>setup(({dir,gateway,memoryId})=>{
 const proof={internalToken:'test-only'}
 const args={memoryId,accountTag:A,fragments,sourceProof:proof}
 assert.equal(gateway.attachMemoryDetails(args).ok,true)
 const lock=join(dir,'life-memory','details','v1',A,memoryId+'.json.lock')
 const child=spawnSync(process.execPath,['-e','process.exit(0)'],{stdio:'ignore',windowsHide:true})
 assert.equal(child.error,undefined);assert.equal(child.status,0)
 const dead=child.pid
 assert.ok(Number.isSafeInteger(dead)&&dead>0&&dead!==process.pid,'spawnSync must return a real child PID')
 const old=new Date(Date.now()-120000)
 const claim=pid=>{writeFileSync(lock,JSON.stringify({pid,token:'a'.repeat(32),at:+old}));utimesSync(lock,old,old)}
 claim(process.pid);assert.equal(gateway.attachMemoryDetails(args).ok,false);assert.equal(existsSync(lock),true);rmSync(lock)
 // An exited child is not automatically a proven absent PID (Windows may
 // still report a process handle or permission failure, and PIDs can be reused).
 let probe='alive';try{process.kill(dead,0)}catch(error){probe=String(error?.code||'unknown')}
 t.diagnostic('exited child PID probe: '+probe)
 claim(dead);const actual=gateway.attachMemoryDetails(args)
 assert.equal(actual.ok,probe==='ESRCH',JSON.stringify({probe,reason:actual.reason,error:actual.error}))
 assert.equal(existsSync(lock),probe!=='ESRCH')
 if(existsSync(lock))rmSync(lock)
 // Independently verify both required production outcomes with the real
 // Gateway and filesystem, mocking only the queried child PID signal probe.
 const realKill=process.kill
 for(const code of ['EPERM','ESRCH']){
   const mock=t.mock.method(process,'kill',(pid,signal)=>{if(pid===dead&&signal===0){const e=Error(code);e.code=code;throw e}return realKill.call(process,pid,signal)})
   try{
     claim(dead)
     if(code==='ESRCH'){assert.equal(gateway.attachMemoryDetails(args).ok,true);assert.equal(existsSync(lock),false)}
     else{assert.equal(gateway.attachMemoryDetails(args).ok,false);assert.equal(existsSync(lock),true);rmSync(lock)}
   }finally{mock.mock.restore()}
 }
 mkdirSync(lock);assert.equal(gateway.attachMemoryDetails(args).ok,false);assert.equal(existsSync(lock),true)
}))


test('owner inspection reads complete bounded attachments by source without expanding model recall budget',()=>setup(({gateway,memoryId,setTime,setAccount})=>{
 const second={...event,key:'video-explore:dev6-long-full-detail',at:NOW+1000}
 gateway.recordEvents([second]);const other=gateway.videoEvidenceTrace({accountTag:A,bvid:BV}).find(e=>e.memoryId!==memoryId).memoryId
 const many=Array.from({length:24},(_,i)=>({...fragments[0],fragmentId:'frame-'+String(i).padStart(4,'0'),timeAnchorMs:[1000+i*250,1000+i*250],content:i===23?'独特的朱红色雨伞立在门框旁。':'实际观察片段 '+i+'：'+('人物动作与暖色场景，'.repeat(45))}))
 for(const [id,parts] of [[memoryId,many],[other,fragments]])assert.equal(gateway.attachMemoryDetails({memoryId:id,accountTag:A,fragments:parts,sourceProof:{internalToken:'test-only'}}).ok,true)
 const args={bvid:BV,accountTag:A,visibility:'public-event'},index=gateway.inspectVideoDetails(args)
 assert.equal(index.ok,true);assert.equal(index.sources.length,2);assert.equal(index.totalFragments,25)
 const full=gateway.inspectVideoDetails({...args,sourceMemoryId:memoryId})
 assert.equal(full.fragments.length,24);assert.equal(full.truncated,false);assert.equal(full.fragments.at(-1).timeAnchorMs[0],6750)
 assert.match(full.fragments.at(-1).content,/朱红色雨伞/)
 assert.equal(gateway.expandMemoryDetail({memoryId,accountTag:A,maxBytes:8192}).truncated,true)
 assert.ok(gateway.visualDetailCandidates({accountTag:A,ids:[memoryId]})[0].parts.some(p=>p.note.includes('朱红色雨伞')))
 assert.equal(gateway.inspectVideoDetails({...args,visibility:'private-session',sourceMemoryId:memoryId}).ok,false)
 setAccount(B);assert.equal(gateway.inspectVideoDetails(args).ok,false);setAccount(A)
 setTime(NOW+14*DAY);assert.equal(gateway.inspectVideoDetails(args).ok,false)
}))


test('time-targeted deep recall selects earlier evidence BEFORE the model byte cap and never replays forgotten data',()=>setup(({gateway,memoryId,setAccount,setTime})=>{
 const sourceProof={internalToken:'test-only'}
 const early=[{...fragments[0],fragmentId:'early-zero',content:'最初的红色椅子。',timeAnchorMs:[0,0]},
   {...fragments[0],fragmentId:'early-twenty',content:'二十秒的蓝色杯子。',timeAnchorMs:[20000,20000]},
   {...fragments[0],fragmentId:'outside-range',content:'另一个时间的独特内容。',timeAnchorMs:[21000,21000]}]
 assert.equal(gateway.attachMemoryDetails({memoryId,accountTag:A,fragments:early,sourceProof}).ok,true)
 gateway.recordEvents([{...event,key:'video-explore:latest-long-focus',at:NOW+1000,
  experience:{...event.experience,visualReceipt:{source:'decoded-public-video',frameCount:12,firstAtMs:98000,lastAtMs:112000}}}])
 const other=gateway.videoEvidenceTrace({accountTag:A,bvid:BV}).find(e=>e.memoryId!==memoryId).memoryId
 const late=Array.from({length:12},(_,i)=>({...fragments[0],fragmentId:'late-'+i,sourceRef:'verified:observation:late',content:('后段场景详细描述。'.repeat(139)),timeAnchorMs:[98000+i*1000,98000+i*1000]}))
 assert.equal(gateway.attachMemoryDetails({memoryId:other,accountTag:A,fragments:late,sourceProof}).ok,true)
 const opts={bvid:BV,accountTag:A,maxBytes:4096}
 const untargeted=gateway.recallVideoDetails(opts)
 assert.equal(untargeted.truncated,true);assert.ok(!untargeted.fragments.some(f=>f.fragmentId==='early-zero'))
 const targeted=gateway.recallVideoDetails({...opts,startMs:0,endMs:20000,firstObservation:true})
 assert.equal(targeted.ok,true);assert.deepEqual(targeted.requestedRangeMs,[0,20000]);assert.equal(targeted.firstCurrentObservation,true)
 assert.deepEqual(targeted.fragments.map(f=>f.fragmentId),['early-zero','early-twenty']);assert.ok(targeted.bytes<=4096)
 const all=gateway.recallVideoDetails({...opts,startMs:0,endMs:20000});assert.deepEqual(all.fragments.map(f=>f.fragmentId),['early-zero','early-twenty'])
 assert.equal(gateway.recallVideoDetails({...opts,startMs:30000,endMs:31000}).reason,'no-detail-in-time-range')
 assert.equal(gateway.recallVideoDetails({...opts,startMs:20000,endMs:0}).reason,'invalid-detail-time-range')
 assert.equal(gateway.recallVideoDetails({...opts,startMs:0}).reason,'invalid-detail-time-range')
 setAccount(B);assert.equal(gateway.recallVideoDetails({...opts,startMs:0,endMs:20000}).ok,false);setAccount(A)
 setTime(NOW+14*DAY);assert.equal(gateway.recallVideoDetails({...opts,startMs:0,endMs:20000}).ok,false)
}))

test('time-targeted recall sees a legacy appended focus outside the original parent envelope without inventing a single frame',()=>setup(({gateway,memoryId})=>{
 const review={reviewStatus:'model-observation-not-independent-semantic-proof',startMs:49000,endMs:61000,frameTimesMs:[49500,50500,60500],description:'实际采样的合并分镜描述。'}
 assert.equal(gateway.recordVerifiedFocusRevision({memoryId,accountTag:A,bvid:BV,sourceProof:{internalToken:'test-only'},sourceRef:'focus:'+'c'.repeat(32),review}).ok,true)
 const found=gateway.recallVideoDetails({bvid:BV,accountTag:A,startMs:50000,endMs:50000})
 assert.equal(found.ok,true);assert.deepEqual(found.fragments[0].timeAnchorMs,[49000,61000])
}))


test('paged deep recall returns all currently valid fragments without repeating or confusing unread evidence with forgetting',()=>setup(({gateway,memoryId,setAccount,setTime})=>{
 const proof={internalToken:'test-only'}
 const parts=Array.from({length:24},(_,i)=>({...fragments[0],fragmentId:'page-'+String(i).padStart(2,'0'),content:'片段'+i+'：'+('实际采样的画面描述。'.repeat(30)),timeAnchorMs:[i*1000,i*1000]}))
 assert.equal(gateway.attachMemoryDetails({memoryId,accountTag:A,fragments:parts,sourceProof:proof}).ok,true)
 const opts={bvid:BV,accountTag:A,ownerSession:true,order:'earliest',maxBytes:4096}
 const first=gateway.recallVideoDetails(opts);assert.equal(first.ok,true);assert.equal(first.totalFragments,24);assert.ok(first.hasMore&&first.nextCursor);assert.ok(first.bytes<=4096)
 assert.equal(gateway.recallVideoDetails({...opts,cursor:first.nextCursor.slice(0,-1)+'z'}).reason,'invalid-detail-cursor')
 assert.equal(gateway.recallVideoDetails({...opts,cursor:first.nextCursor,ownerSession:false}).reason,'invalid-detail-cursor')
 assert.equal(gateway.recallVideoDetails({...opts,cursor:first.nextCursor,startMs:0,endMs:2000}).reason,'invalid-detail-cursor')
 setAccount(B);assert.equal(gateway.recallVideoDetails({...opts,cursor:first.nextCursor}).ok,false);setAccount(A)
 let page=first,ids=first.fragments.map(f=>f.fragmentId),calls=1
 while(page.hasMore&&calls++<30){page=gateway.recallVideoDetails({...opts,maxBytes:8192,cursor:page.nextCursor});assert.equal(page.ok,true);assert.equal(page.totalFragments,24);assert.ok(page.bytes<=8192);ids.push(...page.fragments.map(f=>f.fragmentId))}
 assert.deepEqual(ids,parts.map(f=>f.fragmentId));assert.equal(page.remainingFragments,0);assert.equal(page.hasMore,false)
 assert.equal(gateway.attachMemoryDetails({memoryId,accountTag:A,fragments:[{...parts[0],fragmentId:'new-page-evidence',content:'new verified evidence'}],sourceProof:proof}).ok,true)
 assert.equal(gateway.recallVideoDetails({...opts,cursor:first.nextCursor}).reason,'detail-cursor-stale')
 setTime(NOW+14*DAY);assert.equal(gateway.recallVideoDetails({...opts,cursor:first.nextCursor}).ok,false)
}))

test('oversize legacy evidence is paged as Unicode-safe text of the same observation, never skipped or split into fake times',()=>setup(({gateway,memoryId})=>{
 const content='画面𠮷🌧️描述'.repeat(1000)
 const part={...fragments[0],content,fragmentId:'long-board',timeAnchorMs:[1000,9000]}
 assert.equal(gateway.attachMemoryDetails({memoryId,accountTag:A,fragments:[part],sourceProof:{internalToken:'test-only'}}).ok,true)
 const opts={bvid:BV,accountTag:A,ownerSession:true,maxBytes:4096}
 let page=gateway.recallVideoDetails(opts),text='',offset=0,calls=0
 do{assert.equal(page.ok,true);assert.equal(page.totalFragments,1);assert.equal(page.fragments.length,1);assert.ok(page.bytes<=4096);const f=page.fragments[0];assert.equal(f.fragmentId,part.fragmentId);assert.deepEqual(f.timeAnchorMs,part.timeAnchorMs);assert.equal(f.contentCharRange[0],offset);offset=f.contentCharRange[1];text+=f.content;assert.ok(++calls<30);if(!page.hasMore)break;page=gateway.recallVideoDetails({...opts,cursor:page.nextCursor})}while(true)
 assert.equal(text,content);assert.equal(offset,Array.from(content).length);assert.equal(page.remainingFragments,0)
}))


test('paged deep recall continues beyond twelve observation sources and keeps the total accurate',()=>setup(({gateway,memoryId})=>{
 const proof={internalToken:'test-only'}
 const attach=id=>assert.equal(gateway.attachMemoryDetails({memoryId:id,accountTag:A,fragments:[{...fragments[0],content:'本次真实观察。'}],sourceProof:proof}).ok,true)
 attach(memoryId)
 for(let i=0;i<13;i++){
  gateway.recordEvents([{...event,key:'video-explore:page-source-'+i,at:NOW+1000+i}])
  attach(gateway.videoEvidenceTrace({accountTag:A,bvid:BV})[0].memoryId)
 }
 const opts={bvid:BV,accountTag:A,ownerSession:true,maxBytes:12288}
 const first=gateway.recallVideoDetails(opts);assert.equal(first.totalFragments,14);assert.equal(first.sources.length,12);assert.equal(first.remainingFragments,2);assert.ok(first.nextCursor)
 const second=gateway.recallVideoDetails({...opts,cursor:first.nextCursor});assert.equal(second.sources.length,2);assert.equal(second.remainingFragments,0);assert.equal(second.hasMore,false)
 assert.equal(new Set([...first.fragments,...second.fragments].map(f=>f.memoryId)).size,14)
 assert.ok(JSON.stringify(first).length<16000)
}))


test('release compatibility: more than 100 verified deep attachments can be exported, restored and reopened without losing grouped observation identities',()=>setup(({dir,gateway,memoryId})=>{
 const events=Array.from({length:100},(_,i)=>({...event,key:'video-explore:release-compat-'+i,at:NOW+i+1}))
 assert.equal(gateway.recordEvents(events).added,100)
 const root=JSON.parse(readFileSync(gateway.file,'utf8')).episodes.find(e=>e.id===memoryId)
 assert.equal(root.visualObservations.length,100)
 const ids=[memoryId,...root.visualObservations.map(e=>e.id)]
 for(const id of ids)assert.equal(gateway.attachMemoryDetails({memoryId:id,accountTag:A,fragments,sourceProof:{internalToken:'test-only'}}).ok,true)
 const bundle=createLifeMemoryBackup(dir)
 assert.equal(Object.keys(bundle.files).filter(name=>name.startsWith('life-memory/details/v1/')).length,101)
 const dest=mkdtempSync(join(tmpdir(),'detail-release-upgrade-'))
 try{
  restoreLifeMemoryBackup(dest,bundle)
  const reopened=createLifeMemoryGateway({dataDir:dest,getAccountTag:()=>A,now:()=>NOW+5000})
  try{
   assert.equal(reopened.status().nestedVisualObservations,100)
   assert.equal(reopened.status().details.attachments,101)
   for(const id of ids)assert.equal(reopened.expandMemoryDetail({memoryId:id,accountTag:A}).ok,true)
   assert.equal(reopened.expandMemoryDetail({memoryId:ids.at(-1),accountTag:B}).ok,false)
  }finally{reopened.close()}
 }finally{rmSync(dest,{recursive:true,force:true})}
}))

// dev.16: verify the durable parent+detail transaction through real files,
// not a fabricated successful return from the storage layer.
test('fresh verified observation and pending detail survive restart, account switch and backup refusal',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'detail-transaction-'));let account=A,clock=NOW+5000
 const options={dataDir:dir,getAccountTag:()=>account,now:()=>clock,admitMemoryDetails:({episode,sourceProof})=>sourceProof?.internalToken==='test-only'&&episode.accountTag===account,logger:{warn(){}}}
 let g=createLifeMemoryGateway(options)
 try{
  const {createHash}=await import('node:crypto')
  const fresh={...event,key:'video-explore:dev16-fresh-transaction',visualObservationState:'fresh'}
  const id='e-'+createHash('sha256').update(fresh.key).digest('hex').slice(0,18)
  const folder=join(dir,'life-memory','details','v1',A),lock=join(folder,id+'.json.lock');mkdirSync(folder,{recursive:true})
  writeFileSync(lock,JSON.stringify({pid:process.pid,token:'a'.repeat(32),at:Date.now()}))
  const old=createLifeMemoryBackup(dir)
  const coordinator=createLifeMemoryCoordinator({dataDir:dir,memoryGateway:g,getAccountTag:()=>account,now:()=>clock,lifeReflection:{addEvents:()=>({ok:true})},logger:{warn(){}}})
  const stored=await coordinator.recordEvents([fresh],{detailAdmission:{fragments,sourceProof:{internalToken:'test-only'}}})
  assert.equal(stored.ok,true);assert.equal(stored.detailWrite.pending,true)
  const snapshot=JSON.parse(readFileSync(g.file,'utf8'))
  assert.equal(snapshot.pendingVisualDetails.length,1);assert.equal(snapshot.pendingVisualDetails[0].memoryId,id)
  assert.equal(g.videoEvidenceTrace({accountTag:A,bvid:BV})[0].memoryId,id)
  assert.equal(g.expandMemoryDetail({memoryId:id,accountTag:A}).ok,false)
  assert.equal(g.recallVideoDetails({bvid:BV,accountTag:A,startMs:1000,endMs:9000}).reason,'detail-write-pending')
  assert.equal(g.inspectVideoDetails({bvid:BV,accountTag:A,visibility:'public-event',sourceMemoryId:id}).reason,'detail-write-pending')
  assert.deepEqual(g.visualDetailCandidates({accountTag:A,ids:[id]}),[])
  assert.equal(g.memoryDetailInfo({memoryId:id,accountTag:A}).available,false)
  assert.throws(()=>createLifeMemoryBackup(dir),/待写记录/)
  assert.throws(()=>collectBackupFiles(dir),/待写记录/)
  assert.throws(()=>restoreLifeMemoryBackup(dir,old),/待写记录/)
  assert.doesNotMatch(readFileSync(coordinator.file,'utf8'),/frame-0001|internalToken/,'proof and detailed source must not enter event outbox')
  g.close();account=B;rmSync(lock);g=createLifeMemoryGateway(options)
  assert.equal(g.recoverPendingVisualDetails().pending,1);assert.equal(g.expandMemoryDetail({memoryId:id,accountTag:B}).ok,false)
  account=A;assert.equal(g.recoverPendingVisualDetails().pending,0)
  const deep=g.expandMemoryDetail({memoryId:id,accountTag:A});assert.equal(deep.ok,true);assert.equal(deep.totalFragments,1)
  assert.equal(g.recordEvents([fresh]).added,0);assert.equal(g.recoverPendingVisualDetails().pending,0)
  assert.equal(createLifeMemoryBackup(dir).files[`life-memory/details/v1/${A}/${id}.json`].includes('frame-0001'),true)
 }finally{g.close();rmSync(dir,{recursive:true,force:true})}
})

test('process exit immediately after atomic deep replacement recovers the exact shallow revision once',()=>setup(({dir,gateway,memoryId})=>{
 const {status}=(()=>{try{
  const moduleUrl=new URL('../lib/life-memory-gateway.mjs',import.meta.url).href
  const code=`import fs from 'node:fs';import {syncBuiltinESMExports} from 'node:module';import {createLifeMemoryGateway} from ${JSON.stringify(moduleUrl)};const [dir,id]=process.argv.slice(1);const g=createLifeMemoryGateway({dataDir:dir,getAccountTag:()=>${JSON.stringify(A)},now:()=>${NOW+5000},admitMemoryDetails:()=>true,logger:{warn(){}}});const orig=fs.renameSync;fs.renameSync=(a,b)=>{orig(a,b);if(String(b).endsWith(id+'.json'))process.exit(71)};syncBuiltinESMExports();g.recordVerifiedFocusRevision({memoryId:id,accountTag:${JSON.stringify(A)},bvid:${JSON.stringify(BV)},sourceProof:{},sourceRef:'focus:'+'e'.repeat(32),review:{reviewStatus:'model-observation-not-independent-semantic-proof',startMs:1000,endMs:8000,frameTimesMs:[3000],description:'已核验局部观察'}});process.exit(72);`
  execFileSync(process.execPath,['--input-type=module','-e',code,dir,memoryId]);return {status:0}
 }catch(error){return error}})()
 assert.equal(status,71,'child must exit at actual attachment replacement')
 const folder=join(dir,'life-memory','details','v1',A),detailFile=join(folder,memoryId+'.json')
 assert.equal(JSON.parse(readFileSync(detailFile,'utf8')).fragments.length,1)
 const pending=JSON.parse(readFileSync(gateway.file,'utf8'));assert.equal(pending.pendingVisualDetails.length,1)
 assert.equal(pending.episodes[0].focusRevision,undefined)
 // Age only locks of the known exited child; exercise real dead-owner reclaim.
 for(const lock of [gateway.file+'.lock',detailFile+'.lock']){assert.ok(existsSync(lock));utimesSync(lock,new Date(Date.now()-60_000),new Date(Date.now()-60_000))}
 const reopened=createLifeMemoryGateway({dataDir:dir,now:()=>NOW+5000,getAccountTag:()=>A,logger:{warn(){}}})
 try{
  assert.equal(reopened.recoverPendingVisualDetails().pending,0)
  assert.equal(reopened.expandMemoryDetail({memoryId,accountTag:A}).totalFragments,1)
  assert.equal(JSON.parse(readFileSync(reopened.file,'utf8')).episodes[0].focusRevision.version,1)
  assert.equal(reopened.recoverPendingVisualDetails().pending,0)
  assert.equal(JSON.parse(readFileSync(reopened.file,'utf8')).episodes[0].focusRevision.version,1)
 }finally{reopened.close()}
}))

test('pending deep evidence is revoked on fading, never replayed from an older backup',()=>setup(({dir,gateway,memoryId,setTime})=>{
 const old=createLifeMemoryBackup(dir),folder=join(dir,'life-memory','details','v1',A),lock=join(folder,memoryId+'.json.lock')
 mkdirSync(folder,{recursive:true});writeFileSync(lock,JSON.stringify({pid:process.pid,token:'a'.repeat(32),at:Date.now()}))
 const result=gateway.attachMemoryDetails({memoryId,accountTag:A,fragments,sourceProof:{internalToken:'test-only'}})
 assert.equal(result.pending,true)
 setTime(NOW+14*DAY);assert.equal(gateway.recoverPendingVisualDetails().pending,0)
 rmSync(lock);assert.equal(gateway.expandMemoryDetail({memoryId,accountTag:A}).ok,false)
 restoreLifeMemoryBackup(dir,old);assert.equal(gateway.recoverPendingVisualDetails().pending,0)
 assert.equal(gateway.expandMemoryDetail({memoryId,accountTag:A}).ok,false)
 assert.equal(gateway.status().details.attachments,0)
}))

test('conflicting fragment identities are rejected before staging; a forged fresh admission cannot create pending evidence',()=>setup(({gateway,memoryId})=>{
 const proof={internalToken:'test-only'}
 assert.equal(gateway.attachMemoryDetails({memoryId,accountTag:A,fragments,sourceProof:proof}).ok,true)
 const conflict=gateway.attachMemoryDetails({memoryId,accountTag:A,fragments:[{...fragments[0],content:'不同的证据'}],sourceProof:proof})
 assert.equal(conflict.ok,false);assert.equal(gateway.recoverPendingVisualDetails().pending,0)
 const bad={...event,key:'video-explore:forged-admission',visualObservationState:'fresh'}
 assert.equal(gateway.recordEvents([bad],{detailAdmission:{fragments,sourceProof:{internalToken:'forged'}}}).detailWrite.ok,false)
 assert.equal(gateway.recoverPendingVisualDetails().pending,0);assert.equal(gateway.status().details.attachments,1)
}))


test('owner private reverse lookup without BV stays local, scoped and excluded from public projection',()=>{
 const dir=mkdtempSync(join(tmpdir(),'dafeiyu-private-reverse-'));let tag=A,enabled=true,at=NOW+5000,current=true,semanticCalls=0
 const cfg=()=>({mainSessionMemoryEnabled:enabled,mainSessionMemoryEmbeddingEnabled:true,mainSessionMemoryHalfLifeDays:15})
 const gateway=createLifeMemoryGateway({dataDir:dir,now:()=>at,getAccountTag:()=>tag,getConfig:cfg,admitMemoryDetails:()=>true})
 try{
  gateway.recordEvents([event,{...event,key:'video-explore:private-reverse',experience:{...event.experience,source:'main-session'}}])
  const trace=gateway.videoEvidenceTrace({accountTag:A,bvid:BV,ownerSession:true}),priv=trace.find(e=>e.visibility==='private-session'),pub=trace.find(e=>e.visibility==='public-event')
  assert.ok(priv&&pub)
  const part={...fragments[0],content:'画面中一只朱红雨伞靠在玻璃门旁。'}
  assert.equal(gateway.attachMemoryDetails({memoryId:priv.memoryId,accountTag:A,ownerSession:true,fragments:[part]}).ok,true)
  assert.equal(gateway.attachMemoryDetails({memoryId:pub.memoryId,accountTag:A,fragments}).ok,true)
  const retriever=createMemoryRetriever({getMemories:()=>[],getConfig:cfg,getOwnerPrivateVisualCandidates:o=>gateway.ownerPrivateVisualCandidates(o),getVisualDetailCandidates:o=>gateway.visualDetailCandidates(o),semanticSearch:async()=>{semanticCalls++;throw Error('private data must not enter embedding')}})
  const args={accountTag:A,query:'朱红雨伞',isCurrent:()=>current}
  const rows=retriever.ownerPrivateVisualRecall(args)
  assert.equal(rows.length,1);assert.equal(rows[0].memoryId,priv.memoryId);assert.equal(rows[0].visibility,'private-session');assert.match(rows[0].historicalDetail.note,/朱红雨伞/);assert.deepEqual(rows[0].historicalDetail.timeAnchorMs,[1000,9000])
  assert.equal(semanticCalls,0);assert.deepEqual(publicVisualAssociationContext([{...rows[0],recallRoute:'direct'}]),[])
  assert.deepEqual(gateway.visualDetailCandidates({accountTag:A,ids:[priv.memoryId],visibility:'private-session',ownerSession:true}),[])
  assert.deepEqual(gateway.ownerPrivateVisualCandidates({accountTag:A,ids:[pub.memoryId]}),[])
  assert.deepEqual(retriever.ownerPrivateVisualRecall({...args,query:'火星探测器'}),[])
  current=false;assert.deepEqual(retriever.ownerPrivateVisualRecall(args),[]);current=true
  assert.deepEqual(retriever.ownerPrivateVisualRecall({...args,isCurrent:undefined}),[])
  tag=B;assert.deepEqual(retriever.ownerPrivateVisualRecall(args),[]);tag=A
  enabled=false;assert.deepEqual(retriever.ownerPrivateVisualRecall(args),[]);assert.deepEqual(gateway.ownerPrivateVisualCandidates({accountTag:A}),[]);enabled=true
  at=NOW+14*DAY;assert.deepEqual(retriever.ownerPrivateVisualRecall(args),[])
 }finally{gateway.close();rmSync(dir,{recursive:true,force:true})}
})

test('private reverse lookup rejects changed snapshots and session switch during live recheck',()=>{
 const row={id:'e-'+'a'.repeat(18),bvid:BV,visibility:'private-session',title:'旧视频',parts:[{note:'朱红雨伞',timeAnchorMs:[1000,1000]}]}
 let reads=0,current=true,change=true
 const retriever=createMemoryRetriever({getMemories:()=>[],getConfig:()=>({mainSessionMemoryEnabled:true}),getOwnerPrivateVisualCandidates:()=>{reads++;if(reads===1)return [row];if(change)return [{...row,title:'changed'}];current=false;return [row]}})
 const args={accountTag:A,query:'朱红雨伞',isCurrent:()=>current}
 assert.deepEqual(retriever.ownerPrivateVisualRecall(args),[]);reads=0;change=false;current=true
 assert.deepEqual(retriever.ownerPrivateVisualRecall(args),[])
})


test('actual main Session recall adapter keeps private hits out of public activation and respects account epoch',async()=>{
 const code=readFileSync(new URL('../index.js',import.meta.url),'utf8'),start=code.indexOf('getVideoAssociationRecall:async (query'),end=code.indexOf('getVideoDetailRecall:',start)
 const source=code.slice(start,end).trim().replace(/,$/,'')
 let epoch=1,blocked=false,recorded=0,privateHit=true,changeDuringRecall=false
 const pub=[{bvid:'BV1234567891',recallRoute:'direct'},{bvid:'BV1234567892',recallRoute:'association'}]
 const priv={bvid:BV,visibility:'private-session',route:'direct',memoryId:'e-'+'a'.repeat(18)}
 const retriever={contextualVisualRecall:async()=>{if(changeDuringRecall)epoch++;return pub},validateContextualVisualRecall:()=>true,offerVisualAssociation:()=>null,ownerPrivateVisualRecall:({isCurrent})=>{assert.equal(isCurrent(),true);return privateHit?[priv]:[]}}
 const adapter=new Function('trustedLifeAccountTag','accountBinding','memoryRetriever','publicVisualAssociationContext','observePublicRecall','return ({'+source+'}).getVideoAssociationRecall')(()=>A,{generation:()=>epoch,status:()=>({blocked})},retriever,publicVisualAssociationContext,()=>recorded++)
 const args={isCurrent:()=>true}
 const mixed=await adapter('朱红雨伞',args);assert.deepEqual(mixed.map(e=>e.bvid),[BV,pub[0].bvid]);assert.equal(recorded,0)
 privateHit=false;assert.equal((await adapter('其他场景',args)).length,2);assert.equal(recorded,1)
 privateHit=true;changeDuringRecall=true;assert.deepEqual(await adapter('朱红雨伞',args),[]);assert.equal(recorded,1)
 blocked=true;assert.deepEqual(await adapter('朱红雨伞',args),[]);assert.equal(recorded,1)
})


test('dev.25 跨进程生命周期使用真实已存公开片段，衰减和新证据阻止旧补看候选',async()=>{
 const {resolveLiveVideoCue,validateVideoRecallGap}=await import('../lib/video-moment-followup.mjs')
 const dir=mkdtempSync(join(tmpdir(),'dafeiyu-cross-turn-revisit-'))
 let at=NOW+5000,account=A,gateway
 const open=()=>createLifeMemoryGateway({dataDir:dir,now:()=>at,getAccountTag:()=>account,getConfig:()=>({mainSessionMemoryHalfLifeDays:15}),admitMemoryDetails:()=>true,logger:{warn(){}}})
 try{
  gateway=open();gateway.recordEvents([event]);const memoryId=gateway.videoEvidenceTrace({accountTag:A,bvid:BV})[0].memoryId
  assert.equal(gateway.attachMemoryDetails({memoryId,accountTag:A,fragments,sourceProof:{}}).ok,true)
  gateway.close();gateway=open();at+=DAY
  const read=options=>gateway.recallVideoDetails({bvid:BV,accountTag:A,visibility:'public-event',ownerSession:false,maxBytes:8192,...options})
  const cue=()=>resolveLiveVideoCue({result:read({}),bvid:BV,description:'出现两个人物'})
  assert.equal(cue()?.toMs,9000)
  const gap=()=>validateVideoRecallGap({bvid:BV,memoryId,startMs:10000,endMs:12000,atSeconds:11,trace:gateway.videoEvidenceTrace({bvid:BV,memoryId,accountTag:A,visualOnly:true}),result:read({startMs:10000,endMs:12000})})
  assert.equal(gap(),true)
  const next={...event,key:'video-explore:dev25-next',at,experience:{...event.experience,visualReceipt:{source:'low-resolution-preview',frameCount:2,firstAtMs:10000,lastAtMs:12000}}}
  gateway.recordEvents([next]);const nextId=gateway.videoEvidenceTrace({accountTag:A,bvid:BV})[0].memoryId
  assert.notEqual(nextId,memoryId)
  assert.equal(gateway.attachMemoryDetails({memoryId:nextId,accountTag:A,fragments:[{...fragments[0],fragmentId:'frame-0002',sourceRef:'verified:observation:sample2',timeAnchorMs:[10000,12000],content:'窗边的白色杯子。'}],sourceProof:{}}).ok,true)
  assert.equal(gap(),false,'同 BV 的新经历已有证据，不应按旧经历再次补看')
  account=B;assert.equal(cue(),null);account=A
  at=NOW+14*DAY;assert.equal(cue(),null);assert.equal(gap(),false)
 }finally{gateway?.close();rmSync(dir,{recursive:true,force:true})}
})


test('shared public deep reader selects exact parent and time, verifies live evidence and never widens to private or other BV',()=>setup(({gateway,memoryId,setAccount,setTime})=>{
 assert.equal(gateway.attachMemoryDetails({memoryId,accountTag:A,fragments,sourceProof:{internalToken:'test-only'}}).ok,true)
 const retriever=createMemoryRetriever({getMemories:()=>[],getConfig:()=>({mainSessionMemoryEnabled:true}),getVisualExperiences:o=>gateway.recentVisualExperienceContext(o),getVideoDetails:o=>gateway.recallVideoDetails(o)})
 const row=gateway.recentVisualExperienceContext({accountTag:A,limit:1,includeMemoryId:true})[0]
 const args={accountTag:A,row,selection:{bvid:BV,startMs:1000,endMs:9000},isCurrent:()=>true,beforeAt:NOW+1}
 const read=retriever.readPublicVisualDetail(args)
 assert.equal(read.ok,true,JSON.stringify(read));assert.match(read.items[0].summary,/两个人物/);assert.match(read.items[0].summary,/1000–9000ms/);assert.equal(read.validateRecall(),true)
 assert.equal(retriever.readPublicVisualDetail({...args,selection:{bvid:BV,startMs:10000,endMs:12000}}).reason,'no-detail-in-time-range')
 assert.equal(retriever.readPublicVisualDetail({...args,selection:{bvid:'BV0987654321'}}).ok,false)
 assert.equal(retriever.readPublicVisualDetail({...args,selection:{bvid:BV,ownerSession:true}}).ok,false)
 assert.equal(retriever.readPublicVisualDetail({...args,beforeAt:NOW}).ok,false)
 assert.equal(retriever.readPublicVisualDetail({...args,isCurrent:()=>false}).ok,false)
 setAccount(B);assert.equal(read.validateRecall(),false);setAccount(A);setTime(NOW+20*DAY);assert.equal(read.validateRecall(),false)
}))


test('shared reader signed paging delivers each fragment once, keeps selector and rejects stale cursor',()=>setup(({gateway,memoryId,setAccount})=>{
 const parts=Array.from({length:5},(_,i)=>({...fragments[0],fragmentId:'page-frame-'+i,sourceRef:'verified:page:'+i,timeAnchorMs:[1000+i*1000,1000+i*1000],content:'观察到窗边角色正在整理不同颜色的纸片，画面编号'+i+'。'}))
 assert.equal(gateway.attachMemoryDetails({memoryId,accountTag:A,fragments:parts,sourceProof:{internalToken:'test-only'}}).ok,true)
 const retriever=createMemoryRetriever({getMemories:()=>[],getConfig:()=>({mainSessionMemoryEnabled:true}),getVisualExperiences:o=>gateway.recentVisualExperienceContext(o),getVideoDetails:o=>gateway.recallVideoDetails(o)})
 const row=gateway.recentVisualExperienceContext({accountTag:A,limit:1,includeMemoryId:true})[0],args={accountTag:A,row,selection:{bvid:BV,startMs:1000,endMs:9000},isCurrent:()=>true,beforeAt:NOW+1}
 const p1=retriever.readPublicVisualDetail(args),p2=retriever.readPublicVisualDetail({...args,pageCursor:p1.nextCursor}),p3=retriever.readPublicVisualDetail({...args,pageCursor:p2.nextCursor});assert.deepEqual([p1,p2,p3].map(p=>p.items.length),[2,2,1]);assert.equal(new Set([p1,p2,p3].flatMap(p=>p.items.map(i=>i.id))).size,5);assert.equal(p3.hasMore,false);assert.equal(p3.nextCursor,undefined)
 assert.equal(retriever.readPublicVisualDetail({...args,pageCursor:p1.nextCursor+'x'}).ok,false);assert.equal(retriever.readPublicVisualDetail({...args,selection:{bvid:BV,startMs:2000,endMs:9000},pageCursor:p1.nextCursor}).ok,false)
 setAccount(B);assert.equal(p1.validateRecall(),false);assert.equal(retriever.readPublicVisualDetail({...args,pageCursor:p1.nextCursor}).ok,false)
}))

for(const mode of ['success','forgotten','forgotten-during-read','invalid-id','repeat','ordinary'])test('reflection bounded deep recall: '+mode,async()=>{
 const dir=mkdtempSync(join(tmpdir(),'dsh-reflect-detail-'));let clock=NOW+5000,calls=0,commits=0,observed=0;const cfg={mainSessionMemoryEnabled:true,mainSessionMemoryHalfLifeDays:15,mainSessionReflectionAuto:true,mainSessionReflectionMinCandidates:2}
 const gateway=createLifeMemoryGateway({dataDir:dir,now:()=>clock,getAccountTag:()=>A,getConfig:()=>cfg,admitMemoryDetails:()=>true,logger:{warn(){}}})
 try{gateway.recordEvents([event]);const id=gateway.videoEvidenceTrace({accountTag:A,bvid:BV})[0].memoryId;assert.equal(gateway.attachMemoryDetails({memoryId:id,accountTag:A,fragments,sourceProof:{}}).ok,true)
 const retriever=createMemoryRetriever({getMemories:()=>[],getConfig:()=>cfg,getVisualExperiences:o=>gateway.recentVisualExperienceContext(o),getVideoDetails:o=>gateway.recallVideoDetails(o)})
 let selected;const life=createLifeReflection({dataDir:dir,getConfig:()=>cfg,getAccountTag:()=>A,memoryGateway:gateway,now:()=>clock,commitMemories:()=>{commits++;return {added:0,rows:[]}},readPublicDetail:async({accountTag,source,selection,isCurrent})=>{const result=retriever.readPublicVisualDetail({accountTag,row:{memoryId:source.id,bvid:source.bvid},selection,isCurrent});if(mode==='forgotten-during-read'){clock=NOW+14*DAY;gateway.status()}return result},onPublicDetailRecall:({id:got})=>{assert.equal(got,id);observed++;assert.equal(gateway.reinforceConfirmedPublicDetail({accountTag:A,id}).updated,1);assert.equal(gateway.reinforceConfirmedPublicDetail({accountTag:A,id}).updated,0);assert.equal(gateway.reinforceConfirmedPublicDetail({accountTag:'b'.repeat(16),id}).ok,false)},invokeModel:async prompt=>{
 if(++calls===1){assert.match(prompt,/recall_detail/);selected=JSON.parse(prompt.split('<candidate_data>').at(-1).split('</candidate_data>')[0])[0].id;return JSON.stringify(mode==='ordinary'?{memories:[]}:{recall_detail:{candidate_id:mode==='invalid-id'?'c-forged':selected,startMs:1000,endMs:9000}})}
 assert.match(prompt,/<detail_data>/);assert.match(prompt,/两个人物/);assert.ok(!prompt.includes('nextCursor'));if(mode==='forgotten')clock=NOW+14*DAY;return JSON.stringify(mode==='repeat'?{recall_detail:{candidate_id:selected}}:{memories:[]})
 },logger:{warn(){}}});life.addEvents([event]);const result=await life.reflect({force:true});const ok=['success','ordinary'].includes(mode);assert.equal(result.ok,ok,JSON.stringify(result));assert.equal(calls,['invalid-id','ordinary','forgotten-during-read'].includes(mode)?1:2);assert.equal(commits,ok?1:0);assert.equal(observed,mode==='success'?1:0);if(ok)assert.equal(result.detailRecallDelivered,mode==='success'?1:0);else assert.equal(life.status().pending,1);const health=life.status().detailRecallDiagnostics;assert.equal(health.offered,1);assert.equal(health.requested,mode==='ordinary'?0:1);if(mode==='success')assert.equal(gateway.status().health.reinforced,1);else assert.equal(gateway.status().health.reinforced,0)
 }finally{gateway.close();rmSync(dir,{recursive:true,force:true})}
})

// Partial sampling is an independent attachment qualification, never a full
// visual receipt. Use the real gateway transaction and original decay store.
test('verified partial attachment and exact gap revision stay in the same experience through restart and forgetting',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'partial-deep-'));let at=NOW+5000,account=A,gate;const changed=[],invalidated=[]
 const open=()=>createLifeMemoryGateway({dataDir:dir,now:()=>at,getAccountTag:()=>account,getConfig:()=>({mainSessionMemoryHalfLifeDays:15}),admitMemoryDetails:({sourceProof})=>sourceProof?.internalToken==='test-only',onDetailsChanged:id=>changed.push(id),onDetailsInvalidated:ids=>invalidated.push(...ids),logger:{warn(){}}})
 const partial={...event,key:'video-explore:partial-deep-v98',autonomousSelected:true,visualObservationState:'fresh',experience:{...event.experience,vision:false,visualReceipt:undefined,partialVisualReceipt:{source:'low-resolution-preview',sampledTimesMs:[1000,2000,3000],describedTimesMs:[1000,3000],notes:['画面可见绿色草地'],interpretation:'partial-model-observation-not-semantic-proof'}}}
 const ref='observation:'+'a'.repeat(32),part={fragmentId:'partial-frame-1',type:'observed-scene',content:'画面可见绿色草地和白色小鸟',certainty:'model-observation',coverage:'partial-sample',observationSource:'low-resolution-preview',sourceRef:ref,timeAnchorMs:[1000,1000],uncertainties:['仅为局部采样']}
 const proof={internalToken:'test-only'},selector={accountTag:A,bvid:BV,visibility:'public-event'}
 try{
  gate=open();const initial=gate.recordEvents([partial],{detailAdmission:{fragments:[part],sourceProof:proof,sourceRef:ref}});assert.equal(initial.detailWrite?.ok,true,JSON.stringify(initial));
  const gap=gate.partialVideoGapCandidates({accountTag:A})[0],memoryId=gap.memoryId;assert.equal(gap.atMs,2000)
  const original=gate.recallVideoDetails({...selector,memoryId});assert.equal(original.fragments[0].coverage,'partial-sample');assert.equal(original.fragments[0].observedAt,NOW)
  assert.deepEqual(gate.videoEvidenceTrace({accountTag:A,bvid:BV,visualOnly:true}),[]);assert.deepEqual(gate.recentVisualExperienceContext({accountTag:A}),[])
  assert.equal(gate.visualDetailCandidates({accountTag:A,ids:[memoryId]})[0].parts[0].coverage,'partial-sample')
  assert.equal(gate.recallVideoDetails({...selector,startMs:2000,endMs:2000}).reason,'no-detail-in-time-range')
  const review={reviewStatus:'model-observation-not-independent-semantic-proof',startMs:1000,endMs:3000,frameTimesMs:[2000],description:'画面中有一只白色小鸟飞过绿色草地'}
  const focus='focus:'+'b'.repeat(32),next={...part,fragmentId:'partial-focus-2',sourceRef:focus,timeAnchorMs:[2000,2000],content:review.description}
  const options={memoryId,accountTag:A,bvid:BV,review,sourceRef:focus,verifiedFragments:[next],partialGapAtMs:2000}
  assert.equal(gate.recordVerifiedFocusRevision({...options,sourceProof:{}}).ok,false)
  assert.equal(gate.recordVerifiedFocusRevision({...options,sourceProof:proof,verifiedFragments:[{...next,timeAnchorMs:[2000,3000]}]}).ok,false)
  at=NOW+10000;const updated=gate.recordVerifiedFocusRevision({...options,sourceProof:proof});assert.equal(updated.ok,true,JSON.stringify(updated));assert.equal(updated.deepFragments,2)
  assert.equal(gate.recordVerifiedFocusRevision({...options,sourceProof:proof}).ok,false)
  assert.deepEqual(gate.partialVideoGapCandidates({accountTag:A}),[])
  const read=gate.recallVideoDetails({...selector,memoryId,startMs:2000,endMs:2000});assert.equal(read.fragments[0].observedAt,at);assert.equal(read.fragments[0].observationSource,'decoded-public-video');assert.equal(read.fragments[0].memoryId,memoryId)
  assert.deepEqual(gate.videoEvidenceTrace({accountTag:A,bvid:BV,visualOnly:true}),[])
  const retriever=createMemoryRetriever({getMemories:()=>[],getConfig:()=>({mainSessionMemoryEnabled:true}),getVisualExperiences:o=>gate.recentVisualExperienceContext(o),getVideoDetails:o=>gate.recallVideoDetails(o)})
  const rows=await retriever.contextualVisualRecall({accountTag:A,bvids:[BV],queries:['detail'],partialDetails:true});assert.equal(rows[0].coverage,'partial-sample');assert.equal(retriever.validateContextualVisualRecall({accountTag:A,rows}),true)
  const selection={bvid:BV,startMs:2000,endMs:2000},args={accountTag:A,row:rows[0],selection,isCurrent:()=>true}
  assert.equal(retriever.readPublicVisualDetail({...args,beforeAt:at}).items.length,0,'new observation cannot be recalled before it happened')
  const shared=retriever.readPublicVisualDetail({...args,beforeAt:at+1});assert.equal(shared.items.length,1);assert.ok(shared.items[0].summary.includes('2000'));assert.equal(shared.validateRecall(),true)
  assert.ok(changed.includes(memoryId));const pack=createLifeMemoryBackup(dir)
  gate.close();gate=open();assert.equal(gate.recallVideoDetails({...selector,memoryId}).totalFragments,2)
  account=B;assert.equal(gate.recallVideoDetails({...selector,memoryId}).ok,false);account=A
  at=NOW+14*DAY;assert.equal(gate.recallVideoDetails({...selector,memoryId}).ok,false);assert.ok(invalidated.includes(memoryId))
  restoreLifeMemoryBackup(dir,pack);at=NOW+10000;assert.equal(gate.recallVideoDetails({...selector,memoryId}).ok,false);assert.equal(gate.visualDetailCandidates({accountTag:A,ids:[memoryId]}).length,0)
 }finally{gate?.close();rmSync(dir,{recursive:true,force:true})}
})

test('partial source admission rejects invented anchors and private samples remain owner-only',()=>{
 const dir=mkdtempSync(join(tmpdir(),'partial-private-'));const gate=createLifeMemoryGateway({dataDir:dir,now:()=>NOW+5000,getAccountTag:()=>A,getConfig:()=>({mainSessionMemoryEnabled:true}),admitMemoryDetails:({sourceProof})=>sourceProof?.internalToken==='test-only',logger:{warn(){}}})
 const ref='observation:'+'c'.repeat(32),p={...event,visualObservationState:'fresh',key:'video-explore:partial-private-98',experience:{...event.experience,source:'main-session',vision:false,visualReceipt:undefined,partialVisualReceipt:{source:'decoded-public-video',sampledTimesMs:[1000,2000],describedTimesMs:[1000],notes:['画面出现一只白色鸟'],interpretation:'partial-model-observation-not-semantic-proof'}}}
 const part={fragmentId:'partial-private-frame',type:'observed-scene',sourceRef:ref,content:'画面出现一只白色鸟',certainty:'model-observation',coverage:'partial-sample',observationSource:'decoded-public-video',timeAnchorMs:[1000,1000],uncertainties:[]},sourceProof={internalToken:'test-only'}
 try{
  for(const [i,invalid] of [{...part,timeAnchorMs:[2000,2000]},{...part,coverage:undefined},{...part,observationSource:'low-resolution-preview'}].entries())assert.equal(gate.recordEvents([{...p,key:p.key+i}],{detailAdmission:{fragments:[invalid],sourceProof,sourceRef:ref}}).detailWrite?.ok,false)
  const result=gate.recordEvents([p],{detailAdmission:{fragments:[part],sourceProof,sourceRef:ref}});assert.equal(result.detailWrite?.ok,true,JSON.stringify(result))
  assert.equal(gate.recallVideoDetails({accountTag:A,bvid:BV,visibility:'public-event'}).ok,false)
  assert.equal(gate.recallVideoDetails({accountTag:A,bvid:BV,visibility:'private-session',ownerSession:true}).fragments[0].coverage,'partial-sample')
  assert.deepEqual(gate.visualDetailCandidates({accountTag:A}),[]);assert.equal(gate.ownerPrivateVisualCandidates({accountTag:A}).length,1);assert.deepEqual(gate.partialVideoGapCandidates({accountTag:A}),[])
 }finally{gate.close();rmSync(dir,{recursive:true,force:true})}
})



test('async durable ledger lock remains held across awaited sinks and serializes a second writer',async()=>{
 const {withDurableFileLockAsync}=await import('../lib/durable-file-lock.mjs')
 const dir=mkdtempSync(join(tmpdir(),'async-durable-lock-')),lock=join(dir,'ledger.lock')
 let releaseFirst,startedFirst
 const started=new Promise(resolve=>{startedFirst=resolve}),gate=new Promise(resolve=>{releaseFirst=resolve})
 let secondEntered=false
 try{
  const first=withDurableFileLockAsync(lock,async()=>{startedFirst();await gate;return 'first'},{staleMs:5000})
  await started
  const second=withDurableFileLockAsync(lock,async()=>{secondEntered=true;return 'second'},{staleMs:5000,waitMs:1000,retryMs:10})
  await new Promise(resolve=>setTimeout(resolve,30))
  assert.equal(secondEntered,false,'the lock must not be released when the callback first returns a Promise')
  releaseFirst()
  assert.equal(await first,'first');assert.equal(await second,'second');assert.equal(secondEntered,true);assert.equal(existsSync(lock),false)
 }finally{releaseFirst?.();rmSync(dir,{recursive:true,force:true})}
})

test('detail revocations preserve the union across independent stores and reject a busy revocation writer',async()=>{
 const {createLifeMemoryDetailStore}=await import('../lib/life-memory-details.mjs')
 const {withDurableFileLock}=await import('../lib/durable-file-lock.mjs')
 const dir=mkdtempSync(join(tmpdir(),'detail-revocation-lock-'))
 const first='e-'+'1'.repeat(18),second='e-'+'2'.repeat(18)
 try{
  const a=createLifeMemoryDetailStore({dataDir:dir}),b=createLifeMemoryDetailStore({dataDir:dir})
  a.purge([first]);const lock=join(dir,'detail-protection','revocations-v1.json.lock')
  withDurableFileLock(lock,()=>{assert.throws(()=>b.purge([second]),error=>error.code==='LEDGER_BUSY');assert.equal(a.isRevoked(first),true);assert.equal(a.isRevoked(second),false)})
  b.purge([second]);assert.deepEqual([...a.revokedIds()].sort(),[first,second]);assert.deepEqual([...b.revokedIds()].sort(),[first,second]);assert.equal(existsSync(lock),false)
 }finally{rmSync(dir,{recursive:true,force:true})}
})

test('dev118 stale symlink is not an owned durable lock and must not be reclaimed',async t=>{
 const {withDurableFileLock}=await import('../lib/durable-file-lock.mjs')
 const {symlinkSync,lstatSync}=await import('node:fs')
 const dir=mkdtempSync(join(tmpdir(),'dev118-link-lock-'));t.after(()=>rmSync(dir,{recursive:true,force:true}))
 const target=join(dir,'other.json'),lock=join(dir,'ledger.lock')
 const dead=spawnSync(process.execPath,['-e','process.exit(0)']).pid
 writeFileSync(target,JSON.stringify({pid:dead,token:'a'.repeat(32)}));utimesSync(target,new Date(0),new Date(0))
 try{symlinkSync(target,lock,'file')}catch(e){if(['EPERM','EACCES'].includes(e.code)){t.skip('OS does not allow creating symlinks');return}throw e}
 assert.throws(()=>withDurableFileLock(lock,()=>assert.fail('unexpected lock acquisition'),{now:()=>Date.now()+60_000}),e=>e.code==='LEDGER_BUSY')
 assert.equal(lstatSync(lock).isSymbolicLink(),true);assert.equal(JSON.parse(readFileSync(target,'utf8')).token,'a'.repeat(32))
})

test('dev118 rejected async durable operation releases its owned lock for the next writer',async t=>{
 const {withDurableFileLockAsync}=await import('../lib/durable-file-lock.mjs')
 const dir=mkdtempSync(join(tmpdir(),'dev118-async-release-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));const lock=join(dir,'ledger.lock')
 await assert.rejects(withDurableFileLockAsync(lock,async()=>{throw Error('fixture write failure')}),/fixture write failure/)
 assert.equal(existsSync(lock),false);assert.equal(await withDurableFileLockAsync(lock,async()=>42),42)
})


test('dev130 broken detail link is unavailable, not a missing detail available for a new observation',async t=>setup(({dir,gateway,memoryId})=>{
 // Keep the test synchronous with setup; use the imported synchronous helper below.
 const file=join(dir,'life-memory','details','v1',A,memoryId+'.json')
 assert.equal(gateway.attachMemoryDetails({memoryId,accountTag:A,fragments,sourceProof:{internalToken:'test-only'}}).ok,true)
 rmSync(file)
 try{symlinkSync(join(dir,'missing-detail.json'),file,'file')}catch(e){if(['EPERM','EACCES','ENOSYS'].includes(e.code)){t.skip('requires file symlink permission');return}throw e}
 assert.equal(gateway.expandMemoryDetail({memoryId,accountTag:A}).reason,'detail-invalid')
 assert.equal(gateway.attachMemoryDetails({memoryId,accountTag:A,fragments,sourceProof:{internalToken:'test-only'}}).ok,false)
 assert.equal(lstatSync(file).isSymbolicLink(),true)
}))

test('dev130 dangling revocation ledger cannot disclose or replace a forgotten detail',t=>setup(({dir,gateway,memoryId})=>{
 assert.equal(gateway.attachMemoryDetails({memoryId,accountTag:A,fragments,sourceProof:{internalToken:'test-only'}}).ok,true)
 const folder=join(dir,'detail-protection');mkdirSync(folder,{recursive:true});const file=join(folder,'revocations-v1.json')
 try{symlinkSync(join(dir,'missing-revocations.json'),file,'file')}catch(e){if(['EPERM','EACCES','ENOSYS'].includes(e.code)){t.skip('requires file symlink permission');return}throw e}
 assert.equal(gateway.expandMemoryDetail({memoryId,accountTag:A}).ok,false)
 assert.equal(gateway.attachMemoryDetails({memoryId,accountTag:A,fragments,sourceProof:{internalToken:'test-only'}}).ok,false)
 assert.equal(lstatSync(file).isSymbolicLink(),true)
}))

test('dev130 failed forgetting protection cannot publish a clear-to-fuzzy transition without a tombstone',()=>setup(({dir,gateway,memoryId,setTime})=>{
 assert.equal(gateway.attachMemoryDetails({memoryId,accountTag:A,fragments,sourceProof:{internalToken:'test-only'}}).ok,true)
 const folder=join(dir,'detail-protection');mkdirSync(folder,{recursive:true});const file=join(folder,'revocations-v1.json')
 writeFileSync(file,'INVALID')
 const live=join(dir,'life-memory','episodic.json'),before=readFileSync(live,'utf8')
 setTime(NOW+14*DAY)
 assert.throws(()=>gateway.decay())
 assert.equal(readFileSync(live,'utf8'),before,'must not publish forgetting without durable revocation')
 rmSync(file);gateway.decay()
 assert.ok(JSON.parse(readFileSync(file,'utf8')).ids.includes(memoryId))
 assert.equal(gateway.expandMemoryDetail({memoryId,accountTag:A}).ok,false)
}))

test('dev130 model evidence admission that changes account cannot leave a replayable deep-write intent',()=>{
 for(const kind of ['attach','focus','fresh']){
  const dir=mkdtempSync(join(tmpdir(),'detail-scope-fence-'));let account=A
  const gate=createLifeMemoryGateway({dataDir:dir,now:()=>NOW+5000,getAccountTag:()=>account,admitMemoryDetails:()=>{account=B;return true},logger:{warn(){}}})
  try{
   let result
   if(kind==='fresh')result=gate.recordEvents([{...event,visualObservationState:'fresh'}],{detailAdmission:{fragments,sourceProof:{},sourceRef:fragments[0].sourceRef}}).detailWrite
   else{
    gate.recordEvents([event]);const memoryId=gate.videoEvidenceTrace({accountTag:A,bvid:BV})[0].memoryId
    result=kind==='attach'?gate.attachMemoryDetails({memoryId,accountTag:A,fragments,sourceProof:{}}):gate.recordVerifiedFocusRevision({memoryId,accountTag:A,bvid:BV,sourceProof:{},sourceRef:'focus:'+'c'.repeat(32),review:{reviewStatus:'model-observation-not-independent-semantic-proof',startMs:1000,endMs:8000,frameTimesMs:[3000],description:'有树木的街角'}})
   }
   assert.equal(result.ok,false,kind)
   account=A;const id=gate.videoEvidenceTrace({accountTag:A,bvid:BV})[0].memoryId
   assert.equal(gate.recoverPendingVisualDetails().pending,0,kind)
   assert.equal(gate.expandMemoryDetail({memoryId:id,accountTag:A}).ok,false,kind)
  }finally{gate.close();rmSync(dir,{recursive:true,force:true})}
 }
})

test('dev130 invalid present detail JSON cannot be mistaken for absent evidence',()=>setup(({dir,gateway,memoryId})=>{
 assert.equal(gateway.attachMemoryDetails({memoryId,accountTag:A,fragments,sourceProof:{internalToken:'test-only'}}).ok,true)
 const file=join(dir,'life-memory','details','v1',A,memoryId+'.json');writeFileSync(file,'null')
 assert.equal(gateway.expandMemoryDetail({memoryId,accountTag:A}).reason,'identity-mismatch')
 assert.equal(gateway.attachMemoryDetails({memoryId,accountTag:A,fragments,sourceProof:{internalToken:'test-only'}}).ok,false)
 assert.equal(readFileSync(file,'utf8'),'null')
}))


for(const kind of ['standalone','business'])test(`cold rollback keeps revoked real deep attachment absent (${kind})`,async()=>{
 const {restorePortableMemoryRollback}=await import('../lib/cold-state-snapshot.mjs')
 const dir=mkdtempSync(join(tmpdir(),'detail-cold-')),root=join(dir,'live'),file=join(dir,'backup.json');mkdirSync(root)
 try{
  writeFileSync(join(root,'character-identity.json'),JSON.stringify({version:1,id:'11111111-1111-4111-8111-111111111111',createdAt:1000}))
  let at=NOW+5000
  const gate=createLifeMemoryGateway({dataDir:root,now:()=>at,getAccountTag:()=>A,getConfig:()=>({mainSessionMemoryHalfLifeDays:15}),admitMemoryDetails:()=>true,logger:{warn(){}}})
  let memoryId,backup
  try{
   gate.recordEvents([event]);memoryId=gate.videoEvidenceTrace({accountTag:A,bvid:BV})[0].memoryId
   assert.equal(gate.attachMemoryDetails({memoryId,accountTag:A,fragments,sourceProof:{internalToken:'test-only'}}).ok,true)
   backup=kind==='standalone'?createLifeMemoryBackup(root):createBackup({root,config:{}})
   const detailKey=`life-memory/details/v1/${A}/${memoryId}.json`;assert.ok(backup.files[detailKey]);writeFileSync(file,JSON.stringify(backup))
   at=NOW+14*DAY;assert.equal(gate.expandMemoryDetail({memoryId,accountTag:A}).ok,false)
  }finally{gate.close()}
  const before=readFileSync(file),result=restorePortableMemoryRollback({root,...(kind==='standalone'?{memory:file}:{snapshot:file}),stoppedConfirmed:true,confirm:'OVERWRITE_PORTABLE_DSH_STATE',checkStopped:()=>({ok:true})})
  assert.equal(result.ok,true);assert.equal(existsSync(join(root,'life-memory','details','v1',A,memoryId+'.json')),false)
  assert.ok(JSON.parse(readFileSync(join(root,'detail-protection','revocations-v1.json'),'utf8')).ids.includes(memoryId))
  assert.notEqual(JSON.parse(readFileSync(join(root,'life-memory','episodic.json'),'utf8')).episodes.find(x=>x.id===memoryId).stage,'clear')
  assert.deepEqual(readFileSync(file),before)
 }finally{rmSync(dir,{recursive:true,force:true})}
})


test('known different CID cannot revise a live observation even with admitted focus proof',()=>setup(({gateway})=>{
 const known={...event,key:'video-explore:cid-parent',experience:{...event.experience,visualReceipt:{...event.experience.visualReceipt,cid:'123'}}}
 gateway.recordEvents([known]);const id='e-'+createHash('sha256').update(known.key).digest('hex').slice(0,18)
 const review={reviewStatus:'model-observation-not-independent-semantic-proof',startMs:2000,endMs:8000,frameTimesMs:[2300,5500],description:'这段画面出现写着菜单的桌面。',cid:'456'}
 const opts={memoryId:id,accountTag:A,bvid:BV,sourceProof:{internalToken:'test-only'},sourceRef:'focus:'+'d'.repeat(32),review}
 assert.equal(gateway.recordVerifiedFocusRevision(opts).reason,'focus-source-cid-mismatch')
 assert.equal(gateway.memoryDetailInfo({memoryId:id,accountTag:A}).available,false)
 assert.equal(gateway.recordVerifiedFocusRevision({...opts,review:{...review,cid:'123'}}).ok,true)
}))

 test('known CID detail projection separates parts and only admits matching focus evidence',()=>{
 const dir=mkdtempSync(join(tmpdir(),'cid-recall-'));let g,now=NOW+5000,account=A;const open=()=>createLifeMemoryGateway({dataDir:dir,now:()=>now,getAccountTag:()=>account,getConfig:()=>({mainSessionMemoryHalfLifeDays:15}),admitMemoryDetails:({sourceProof})=>sourceProof?.internalToken==='test-only',logger:{warn(){}}});
 const make=(cid,key)=>({...event,key:'video-explore:'+key,visualObservationState:'fresh',experience:{...event.experience,visualReceipt:{...event.experience.visualReceipt,cid,frameTimesMs:[1000,9000]}}});
 try{g=open();g.recordEvents([make('1001','part-a'),make('1002','part-b')]);const rows=g.videoEvidenceTrace({accountTag:A,bvid:BV});const a=rows.find(x=>x.visual.cid==='1001').memoryId,b=rows.find(x=>x.visual.cid==='1002').memoryId;
 const proof={internalToken:'test-only'};assert.equal(g.attachMemoryDetails({memoryId:a,accountTag:A,fragments,sourceProof:proof}).ok,true);assert.equal(g.attachMemoryDetails({memoryId:b,accountTag:A,fragments:[{...fragments[0],content:'另一分P的实际描述'}],sourceProof:proof}).ok,true);
 const base={bvid:BV,accountTag:A,visibility:'public-event',maxBytes:8192};const both=g.recallVideoDetails(base);assert.deepEqual(new Set(both.fragments.map(x=>x.cid)),new Set(['1001','1002']));
 assert.deepEqual(g.recallVideoDetails({...base,sourceMemoryId:a}).fragments.map(x=>x.cid),['1001']);
 const ref='focus:'+'b'.repeat(32),review={reviewStatus:'model-observation-not-independent-semantic-proof',startMs:10000,endMs:12000,frameTimesMs:[11000],description:'补看的具体画面',cid:'1001'};
 const focus={fragmentId:'focus-0001',type:'focused-observation',sourceRef:ref,certainty:'model-observation',content:review.description,timeAnchorMs:[11000,11000],uncertainties:[]};
 assert.equal(g.recordVerifiedFocusRevision({memoryId:a,accountTag:A,bvid:BV,review,sourceRef:ref,verifiedFragments:[{...focus,cid:'1002'}],sourceProof:proof}).reason,'focus-source-cid-mismatch');
 assert.equal(g.recordVerifiedFocusRevision({memoryId:a,accountTag:A,bvid:BV,review,sourceRef:ref,verifiedFragments:[focus],sourceProof:proof}).ok,true);
 g.close();g=open();assert.equal(g.recallVideoDetails({...base,sourceMemoryId:a,startMs:11000,endMs:11000}).fragments[0].cid,'1001');
 const page=g.inspectVideoDetails({bvid:BV,accountTag:A,visibility:'public-event',groupMemoryId:a,sourceMemoryId:a});assert.equal(page.fragments.find(x=>x.fragmentId==='focus-0001').cid,'1001');
 assert.equal(g.inspectVideoDetails({bvid:BV,accountTag:A,visibility:'public-event',groupMemoryId:a,sourceMemoryId:b}).ok,false);
 account=B;assert.equal(g.recallVideoDetails({...base,sourceMemoryId:a}).ok,false);account=A;now=NOW+14*DAY;assert.equal(g.recallVideoDetails({...base,sourceMemoryId:a}).ok,false);
 }finally{g?.close();rmSync(dir,{recursive:true,force:true})}
 });

test('owner-selected relevance ranks actual fragments across observations, retains zero matches and binds cursor to topic',()=>setup(({gateway,memoryId,setAccount,setTime})=>{
 const proof={internalToken:'test-only'}
 const old=[{...fragments[0],fragmentId:'old-0',content:'红色石墙。',timeAnchorMs:[1000,1000]},
  {...fragments[0],fragmentId:'old-1',content:'蓝色陶瓷杯',timeAnchorMs:[6000,6000]}]
 assert.equal(gateway.attachMemoryDetails({memoryId,accountTag:A,fragments:old,sourceProof:proof}).ok,true)
 gateway.recordEvents([{...event,key:'video-explore:relevance-new',at:NOW+1000}])
 const newer=gateway.videoEvidenceTrace({accountTag:A,bvid:BV}).find(e=>e.memoryId!==memoryId).memoryId
 const extra=[{...fragments[0],fragmentId:'new-0',content:'绿色树木。',timeAnchorMs:[2000,2000]},
  {...fragments[0],fragmentId:'new-1',content:'陶瓷杯放在桌上。',timeAnchorMs:[8000,8000]}]
 assert.equal(gateway.attachMemoryDetails({memoryId:newer,accountTag:A,fragments:extra,sourceProof:proof}).ok,true)
 const opts={bvid:BV,accountTag:A,ownerSession:true,order:'relevance',query:'蓝色陶瓷杯',maxBytes:1024,maxFragments:1,withReceipt:true}
 const first=gateway.recallVideoDetails(opts)
 assert.equal(first.ok,true,JSON.stringify(first));assert.equal(first.detailOrder,'relevance');assert.equal(first.fragments[0].fragmentId,'old-1')
 assert.equal(first.totalFragments,4);assert.equal(first.validateRecall(),true);assert.ok(first.nextCursor)
 assert.equal(gateway.recallVideoDetails({...opts,query:'绿色树木',cursor:first.nextCursor}).reason,'invalid-detail-cursor')
 assert.equal(gateway.recallVideoDetails({...opts,order:'earliest',cursor:first.nextCursor}).reason,'invalid-detail-cursor')
 assert.equal(gateway.recallVideoDetails({...opts,query:'  '}).reason,'invalid-detail-selector')
 assert.equal(gateway.recallVideoDetails({...opts,ownerSession:false}).reason,'invalid-detail-selector')
 let page=first,ids=[first.fragments[0].fragmentId]
 while(page.hasMore&&ids.length<5){page=gateway.recallVideoDetails({...opts,cursor:page.nextCursor,maxBytes:8192});assert.equal(page.ok,true,JSON.stringify(page));assert.equal(page.validateRecall(),true);ids.push(page.fragments[0].fragmentId)}
 assert.deepEqual(ids,['old-1','new-1','new-0','old-0']);assert.equal(page.hasMore,false)
 const all={...opts,maxBytes:4096,maxFragments:null}
 assert.deepEqual(gateway.recallVideoDetails({...all,order:'earliest'}).fragments.map(f=>f.fragmentId),['old-0','old-1','new-0','new-1'])
 assert.deepEqual(gateway.recallVideoDetails({...all,order:'recent'}).fragments.map(f=>f.fragmentId),['new-0','new-1','old-0','old-1'])
 assert.deepEqual(gateway.recallVideoDetails({...all,query:'unmatched'}).fragments.map(f=>f.fragmentId),['new-0','new-1','old-0','old-1'])
 assert.deepEqual(gateway.recallVideoDetails({...all,startMs:0,endMs:2500}).fragments.map(f=>f.fragmentId),['old-0','new-0'])
 assert.deepEqual(gateway.recallVideoDetails({...all,firstObservation:true}).fragments.map(f=>f.fragmentId),['old-1','old-0'])
 setAccount(B);assert.equal(first.validateRecall(),false);assert.equal(gateway.recallVideoDetails({...opts,cursor:first.nextCursor}).ok,false);setAccount(A)
 assert.equal(gateway.attachMemoryDetails({memoryId:newer,accountTag:A,fragments:[{...extra[1],fragmentId:'new-2',content:'新增真实观察。'}],sourceProof:proof}).ok,true)
 assert.equal(first.validateRecall(),true);assert.equal(gateway.recallVideoDetails({...opts,cursor:first.nextCursor}).reason,'detail-cursor-stale')
 setTime(NOW+14*DAY);assert.equal(first.validateRecall(),false);assert.equal(gateway.recallVideoDetails({...opts,cursor:first.nextCursor}).ok,false)
}))

test('relevance continues an oversized original fragment in Unicode-safe chunks before later zero-match evidence',()=>setup(({gateway,memoryId})=>{
 const content='陶瓷杯𠮷🌧️描述'.repeat(800),part={...fragments[0],fragmentId:'long-topic',content}
 const other={...fragments[0],fragmentId:'other',content:'独立树木观察。'}
 assert.equal(gateway.attachMemoryDetails({memoryId,accountTag:A,fragments:[other,part],sourceProof:{internalToken:'test-only'}}).ok,true)
 const opts={bvid:BV,accountTag:A,ownerSession:true,order:'relevance',query:'陶瓷杯',maxBytes:4096,maxFragments:1}
 let page=gateway.recallVideoDetails(opts),text='',offset=0,calls=0,ids=[]
 do{assert.equal(page.ok,true,JSON.stringify(page));assert.ok(page.bytes<=4096);const f=page.fragments[0];ids.push(f.fragmentId);if(f.fragmentId==='long-topic'){assert.equal(f.contentCharRange[0],offset);offset=f.contentCharRange[1];text+=f.content}assert.ok(++calls<30);if(!page.hasMore)break;page=gateway.recallVideoDetails({...opts,cursor:page.nextCursor})}while(true)
 assert.equal(text,content);assert.equal(ids.at(-1),'other');assert.ok(ids.slice(0,-1).every(id=>id==='long-topic'))
}))
