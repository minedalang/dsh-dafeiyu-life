import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {createLifeAgentEvents} from '../lib/life-agent-events.mjs'
import {readOwnedVideoLedger,videoSelectionReceiptRef} from '../lib/video-owned-ledger.mjs'
import {buildLifeTimeline,groupLifeTimeline} from '../lib/life-timeline.mjs'
const A='abcdefabcdef',R=A+'1234567890ab',BV='BV1abcde1234',t=Date.parse('2026-11-11T09:00:00Z')
test('same-second metadata and verified visual receipts retain true millisecond reverse chronology',()=>{
 const rows=buildLifeTimeline({now:t+5000,days:2,
  lifeDecisions:[{at:t+100,mode:'active',action:'inspect_exploration',verifiedReadKind:'video-metadata',result:'verified-metadata'}],
  explorationEvidence:[{at:t+650,action:'observe-video',bvid:BV,frameCount:12,title:'同一视频'}]})
 const actions=rows.filter(x=>['核验视频资料','观察视频画面'].includes(x.label))
 assert.deepEqual(actions.map(x=>x.label),['观察视频画面'])
 assert.equal(rows.some(x=>x.type==='life-read'),false,'没有同源视频回执的旧决策不得显示无 BV 卡片')
 assert.deepEqual(actions.map(x=>Date.parse(x.at)-t),[650])
 assert.ok(actions.every(x=>!x.continuity),'同一秒不能伪造 Episode 关联')
})

test('verified BV without a stored title is labeled missing, not a fictional video title',()=>{
 const ref='d'.repeat(16),at=t+1000
 const rows=buildLifeTimeline({now:t+5000,days:2,
  lifeDecisions:[{at,mode:'active',action:'inspect_opportunity',result:'verified-metadata',verifiedReadKind:'video-metadata',continuation:ref}],
  explorationEvidence:[{at:at-200,action:'inspect-opportunity',cueRef:ref,bvid:BV,title:''}]})
 const matched=rows.find(x=>x.type==='life-read')
 assert.equal(matched?.bvid,BV);assert.match(matched?.title||'',/标题未记录/)
 assert.equal(matched?.url,'https://www.bilibili.com/video/'+BV)
 const visual=buildLifeTimeline({now:t+5000,days:2,explorationEvidence:[
  {at:at+100,action:'observe-video',bvid:BV,title:'',frameCount:4,visualSource:'low-resolution-preview'}]})
 assert.match(visual.find(x=>x.type==='life-visual')?.title||'',/标题未记录/)
})
test('verified opportunity uses the source-opaque key; other nearby video is never substituted',()=>{
 const ref='a'.repeat(16),other='b'.repeat(16),now=t+30000;
 const decisions=[{at:t+1000,mode:'active',action:'inspect_opportunity',result:'verified-metadata',
  verifiedReadKind:'video-metadata',continuation:ref}]
 const source=[{at:t+800,action:'inspect-opportunity',cueRef:other,bvid:'BV1abcde9999',title:'另一个视频'},
  {at:t+900,action:'inspect-opportunity',cueRef:ref,bvid:BV,title:'真正核验的标题'}]
 const matched=buildLifeTimeline({now,days:2,lifeDecisions:decisions,explorationEvidence:source}).find(x=>x.type==='life-read')
 assert.equal(matched?.bvid,BV);assert.equal(matched?.title,'真正核验的标题')
 const wrong=buildLifeTimeline({now,days:2,lifeDecisions:decisions,explorationEvidence:source.slice(0,1)})
 assert.equal(wrong.find(x=>x.type==='life-read'),undefined)
 const older=buildLifeTimeline({now,days:2,lifeDecisions:[{...decisions[0],continuation:''}],explorationEvidence:source})
 assert.equal(older.find(x=>x.type==='life-read'),undefined,'legacy anonymous read must not attach by nearby timestamp')
})
test('same-episode successive metadata reads keep the latest *preceding* verified BV',()=>{
 const ref='c'.repeat(16),other='BV1abcde1235',at=t+30000;
 const diary=buildLifeTimeline({now:at+1000,days:2,
  lifeDecisions:[{at,mode:'active',action:'inspect_exploration',result:'verified-metadata',verifiedReadKind:'video-metadata',continuation:ref}],
  explorationEvidence:[{at:at-800,action:'inspect-video',episodeRef:ref,bvid:other,title:'上一条视频'},
   {at:at-200,action:'inspect-video',episodeRef:ref,bvid:BV,title:'本次核验视频'}]})
 assert.equal(diary.find(x=>x.type==='life-read')?.bvid,BV)
 const ambiguous=buildLifeTimeline({now:at+1000,days:2,
  lifeDecisions:[{at,mode:'active',action:'inspect_exploration',result:'verified-metadata',verifiedReadKind:'video-metadata',continuation:ref}],
  explorationEvidence:[{at:at-200,action:'inspect-video',episodeRef:ref,bvid:other,title:'第一条'},
   {at:at-200,action:'inspect-video',episodeRef:ref,bvid:BV,title:'第二条'}]})
 assert.equal(ambiguous.find(x=>x.type==='life-read'),undefined,'same-millisecond ambiguity must not fabricate association')
})
test('keyed primary metadata keeps its original time and target without duplicating or consuming other reads',()=>{
 const first='1'.repeat(16),second='2'.repeat(16),observation='3'.repeat(16),episodeRef='a'.repeat(16);
 const metadata={at:t+70,action:'inspect-video',actionRef:first,episodeRef,bvid:BV,title:'本次核验作品'};
 const rows=buildLifeTimeline({now:t+1000,lifeDecisions:[
  {at:t+300,mode:'active',action:'inspect_exploration',result:'verified-metadata',verifiedReadKind:'video-metadata',
   actionRef:first,continuation:episodeRef,continuationResultCode:'fish-chose-rest'}],
  explorationEvidence:[metadata,
   {...metadata,at:t+200,actionRef:second,title:'另次核验作品'},
   {...metadata,at:t+400,action:'observe-video',actionRef:observation,frameCount:4,visualSource:'low-resolution-preview'}]});
 const exact=rows.filter(row=>row.actionRef===first);
 assert.equal(exact.length,1);assert.equal(Date.parse(exact[0].at),metadata.at);assert.equal(exact[0].title,metadata.title);
 assert.match(exact[0].detail,/选择暂时结束探索/);
 assert.equal(rows.find(row=>row.actionRef===second).title,'另次核验作品');
 assert.equal(rows.find(row=>row.actionRef===observation).label,'观察视频画面');
});

test('only exact same-episode metadata and verified vision merge into one public diary event',()=>{
 const ref='e'.repeat(16),rows=buildLifeTimeline({now:t+20000,days:3,
  lifeDecisions:[{at:t+100,mode:'active',action:'inspect_exploration',result:'verified-metadata',
    verifiedReadKind:'video-metadata',continuation:ref}],
  explorationEvidence:[{at:t+80,action:'inspect-video',episodeRef:ref,bvid:BV,title:'测试视频'},
   {at:t+650,action:'observe-video',episodeRef:ref,bvid:BV,frameCount:12,visualSource:'low-resolution-preview',title:'测试视频'}]})
 const matches=rows.filter(x=>x.bvid===BV&&['life-visual','life-read'].includes(x.type))
 assert.equal(matches.length,1)
 assert.equal(matches[0].label,'核验视频资料、并观看了视频画面')
 assert.match(matches[0].detail,/12 个/)
 assert.doesNotMatch(matches[0].detail,/仅核对了/)
})
test('distinct decision receipts sharing a millisecond remain separately clickable',()=>{
 const ref='e'.repeat(16),at=t+100
 const shared={at,mode:'active'}
 const decisions=[
  {...shared,action:'execute_read',verifiedReadKind:'todo-read',result:'done'},
  {...shared,action:'consider_inner_life',result:'inner-life-considered'},
  {...shared,action:'reflect',result:'completed'}
 ].flatMap((row,i)=>[0,1].map(j=>({...row,actionRef:String(i*2+j+1).repeat(16)})))
 const timeline=buildLifeTimeline({now:t+5000,lifeDecisions:decisions})
 assert.equal(timeline.length,6)
 assert.equal(new Set(timeline.map(row=>row.id)).size,6)
 assert.deepEqual(timeline.map(row=>row.actionRef).sort(),decisions.map(row=>row.actionRef).sort())
});

test('independent observations of the same BV and millisecond are not consumed by another episode merge',()=>{
 const ref='e'.repeat(16),other='a'.repeat(16),at=t+650
 const choice={at:t+100,mode:'active',action:'inspect_exploration',result:'verified-metadata',
  verifiedReadKind:'video-metadata',continuation:ref,actionRef:'1'.repeat(16)}
 const meta={at:t+80,action:'inspect-video',episodeRef:ref,bvid:BV,title:'公开资料'}
 const visual={at,action:'observe-video',episodeRef:ref,bvid:BV,frameCount:4,observationId:'1'.repeat(32)}
 const otherVisual={...visual,episodeRef:other,observationId:'2'.repeat(32),frameCount:8}
 const build=(lifeDecisions,explorationEvidence)=>buildLifeTimeline({now:t+20000,lifeDecisions,explorationEvidence})
 const rows=build([choice],[meta,visual,otherVisual])
 assert.equal(rows.length,2)
 assert.equal(rows.filter(r=>r.mergedVisualAt===at).length,1)
 assert.match(rows.find(r=>r.type==='life-visual').detail,/8 个/)
 const parallel=build([],[visual,otherVisual])
 assert.equal(parallel.length,2)
 const oneObservationTwoReads=build([choice,{...choice,actionRef:'2'.repeat(16),at:choice.at+100}],[meta,visual])
 assert.equal(oneObservationTwoReads.length,3)
 assert.equal(oneObservationTwoReads.filter(r=>r.mergedVisualAt!==undefined).length,0)
 const oneReadTwoObservations=build([choice],[meta,visual,{...otherVisual,episodeRef:ref}])
 assert.equal(oneReadTwoObservations.length,3)
 assert.equal(oneReadTwoObservations.filter(r=>r.mergedVisualAt!==undefined).length,0)
 const future=build([choice],[meta,{...visual,at:t+20001}])
 assert.equal(future.length,1);assert.equal(future[0].label,'核验视频资料')
});

test('metadata-only diary explains recorded stop reason without inventing a visual receipt',()=>{
 const ref='e'.repeat(16),rows=buildLifeTimeline({now:t+20000,days:3,
  lifeDecisions:[{at:t+100,mode:'active',action:'inspect_exploration',result:'verified-metadata',
   verifiedReadKind:'video-metadata',continuation:ref,continuationResultCode:'fish-chose-rest'}],
  explorationEvidence:[{at:t+80,action:'inspect-video',episodeRef:ref,bvid:BV,title:'仅核验资料'}]})
 const m=rows.find(x=>x.type==='life-read')
 assert.equal(m.label,'核验视频资料')
 assert.match(m.detail,/Life 选择暂时结束探索：选择先休息/)
 assert.doesNotMatch(m.detail,/仅核对了公开视频资料|这次了解了视频公开资料|不代表已经完整观看或理解画面|画面已核验/)
})
test('metadata-only record without a confirmed stop reason does not invent a reason or show a template disclaimer',()=>{
 const ref='e'.repeat(16),rows=buildLifeTimeline({now:t+20000,days:3,
  lifeDecisions:[{at:t+100,mode:'active',action:'inspect_exploration',result:'verified-metadata',
   verifiedReadKind:'video-metadata',continuation:ref}],
  explorationEvidence:[{at:t+80,action:'inspect-video',episodeRef:ref,bvid:BV,title:'仅核验资料'}]})
 const m=rows.find(x=>x.type==='life-read')
 assert.equal(m.label,'核验视频资料')
 assert.equal(m.detail,'旧记录没有保存本轮后续行动的选择状态。')
})
test('metadata and verified visual diary describes sampled imagery without speculating on audio or subtitles',()=>{
 const ref='f'.repeat(16),rows=buildLifeTimeline({now:t+20000,days:3,
  lifeDecisions:[{at:t+100,mode:'active',action:'inspect_exploration',result:'verified-metadata',verifiedReadKind:'video-metadata',continuation:ref}],
  explorationEvidence:[{at:t+80,action:'inspect-video',episodeRef:ref,bvid:BV,title:'含字幕也可只读图像'},
   {at:t+650,action:'observe-video',episodeRef:ref,bvid:BV,frameCount:24,visualSource:'low-resolution-preview',title:'含字幕也可只读图像'}]})
 const row=rows.find(x=>x.type==='life-read')
 assert.match(row.detail,/24 个 B站低清预览采样画面/)
 assert.doesNotMatch(row.detail,/未听原声|没有字幕|未解码原视频/)
})
test('metadata-only diary renders actual voluntary and technical continuation reason without invented refusal',()=>{
 const ref='f'.repeat(16),base={at:t+100,mode:'active',action:'inspect_exploration',result:'verified-metadata',verifiedReadKind:'video-metadata',continuation:ref}
 const evidence=[{at:t+80,action:'inspect-video',episodeRef:ref,bvid:BV,title:'只读资料'}]
 for(const [code,label] of [['fish-chose-prefer-text','想先阅读文字'],['fish-chose-enough-evidence','现有资料已足够'],
   ['no-eligible-action','没有符合条件'],['continuation-not-started','未进入后续画面观察选择'],
   ['target-not-offered','选择了本轮没有提供'],['model-stop-reason-missing','未附具体原因'],
   ['model-nonvisual-reason-missing','未附带不看画面的原因'],['fish-chose-other-action','更想先做其他探索动作']]){
  const row=buildLifeTimeline({now:t+20000,days:3,lifeDecisions:[{...base,continuationResultCode:code}],
   explorationEvidence:evidence}).find(x=>x.type==='life-read')
  assert.match(row.detail,new RegExp(label))
  assert.doesNotMatch(row.detail,/未听原声|未记录继续观察/)
 }
})
test('real account-scoped decision status exposes only a bounded verified-episode join key and genuine stop reason',()=>{
 const home=mkdtempSync(join(tmpdir(),'dsh-life-timeline-link-'))
 try{
  const account='a'.repeat(16),intentionId='video-intention-test',ref=createHash('sha256')
   .update('life-continuation\0'+intentionId).digest('hex').slice(0,16)
  const events=createLifeAgentEvents({stateDir:home,getAccountTag:()=>account,now:()=>t+100})
  const r=events.recordDecision({action:'inspect_exploration',targetId:intentionId,
   mode:'active',result:'verified-metadata',verifiedReadKind:'video-metadata',
   continuationResultCode:'fish-chose-rest'})
  assert.equal(r.ok,true)
  const row=events.status().timeline[0]
  assert.equal(row.continuation,ref)
  assert.equal(row.continuationResultCode,'fish-chose-rest')
  const diary=buildLifeTimeline({now:t+2000,days:3,lifeDecisions:[row],explorationEvidence:[
   {at:t+50,action:'inspect-video',episodeRef:ref,bvid:BV,title:'有原始视频回执'},
   {at:t+600,action:'observe-video',episodeRef:ref,bvid:BV,frameCount:12,visualSource:'low-resolution-preview',title:'有原始视频回执'}]})
  assert.equal(diary.filter(x=>x.bvid===BV&&['life-read','life-visual'].includes(x.type)).length,1)
  assert.equal(diary.find(x=>x.bvid===BV).label,'核验视频资料、并观看了视频画面')
 }finally{rmSync(home,{recursive:true,force:true})}
})
test('one account round explicitly links selected video, without inventing its time',()=>{
 const rows=buildLifeTimeline({now:t+180000,days:2,watched:[{bvid:BV,day:'2026-11-11',picked:true,roundId:R}],videoRounds:[{ref:A,source:'life-agent',state:'completed',startedAt:t,endedAt:t+60000,pickedCount:1}]})
 const grouped=groupLifeTimeline(rows)
 assert.equal(grouped.chains.length,1)
 assert.deepEqual(grouped.chains[0].rows.map(x=>x.type),['video-round-start','video-round','video'])
 assert.equal(grouped.chains[0].rows[2].dateOnly,true)
 assert.equal(grouped.independent.length,0)
})
test('different round or skipped video must stay separate; timestamp is only recorded when real',()=>{
 const rows=buildLifeTimeline({now:t+180000,days:2,watched:[
   {bvid:BV,day:'2026-11-11',picked:true,roundId:'f'.repeat(24)},
   {bvid:'BV1abcde1235',day:'2026-11-11',picked:false,observedAt:0},
   {bvid:'BV1abcde1236',day:'2026-11-11',picked:true,roundId:R,observedAt:t+20000}],
   videoRounds:[{ref:A,source:'life-agent',state:'completed',startedAt:t,endedAt:t+60000,pickedCount:1}]})
 const grouped=groupLifeTimeline(rows)
 assert.equal(grouped.chains[0].rows.find(x=>x.bvid==='BV1abcde1236').dateOnly,false)
 assert.equal(grouped.independent.filter(x=>x.type==='video').length,2)
})
test('legacy account database remains readable without fictional timestamps',()=>{
 const home=mkdtempSync(join(tmpdir(),'dsh-timeline-'))
 try{
  execFileSync('python',['-c',`import sqlite3,sys\nc=sqlite3.connect(sys.argv[1]);c.execute('CREATE TABLE selected_videos(account TEXT,bvid TEXT,day TEXT,round_id TEXT,status TEXT)');c.execute('CREATE TABLE seen_observations(account TEXT,bvid TEXT,day TEXT,title TEXT,up TEXT,status TEXT)');c.execute('CREATE TABLE comment_receipts(account TEXT,bvid TEXT,rpid TEXT,day TEXT)');c.execute('INSERT INTO selected_videos VALUES (?,?,?,?,?)',('12345','${BV}','2026-11-11','${R}','挑中'));c.commit();c.close()`,join(home,'video-actions.sqlite3')])
  const got=readOwnedVideoLedger({home,uid:'12345'});assert.equal(got.ok,true);assert.equal(got.rows[0].observedAt,0);assert.equal(got.rows[0].roundId,R)
 }finally{rmSync(home,{recursive:true,force:true})}
})

test('new schema returns authentic persisted observation time without clock guessing',()=>{
 const home=mkdtempSync(join(tmpdir(),'dsh-timeline-new-'))
 try{
  execFileSync('python',['-c',`import sqlite3,sys\nc=sqlite3.connect(sys.argv[1]);c.execute('CREATE TABLE selected_videos(account TEXT,bvid TEXT,day TEXT,round_id TEXT,status TEXT,recorded_at_ms INTEGER NOT NULL DEFAULT 0)');c.execute('CREATE TABLE seen_observations(account TEXT,bvid TEXT,day TEXT,title TEXT,up TEXT,status TEXT,recorded_at_ms INTEGER NOT NULL DEFAULT 0)');c.execute('CREATE TABLE comment_receipts(account TEXT,bvid TEXT,rpid TEXT,day TEXT)');c.execute('INSERT INTO selected_videos VALUES (?,?,?,?,?,?)',('12345','${BV}','2026-11-11','${R}','挑中',${t}));c.commit();c.close()`,join(home,'video-actions.sqlite3')])
  const got=readOwnedVideoLedger({home,uid:'12345'});assert.equal(got.ok,true);assert.equal(got.rows[0].observedAt,t)
 }finally{rmSync(home,{recursive:true,force:true})}
})

test('verified metadata diary distinguishes execution, voluntary stop, no subsequent choice and episode completion',()=>{
 const ref='c'.repeat(16),base={at:t+100,mode:'active',action:'inspect_exploration',result:'verified-metadata',verifiedReadKind:'video-metadata',continuation:ref}
 const evidence=[{at:t+80,action:'inspect-video',episodeRef:ref,bvid:BV,title:'有来源的视频'}]
 const cases=[
  ['continued','step-verified',/核验资料后，Life 继续探索了其他内容/],
  ['life-ended','fish-chose-enough-evidence',/Life 选择暂时结束探索：认为现有资料已足够/],
  ['life-ended','model-stop-reason-missing',/Life 选择暂时结束探索：选择结束，未附/],
  ['not-started','no-eligible-action',/本轮未进入后续行动选择：本轮没有符合条件/],
  ['blocked','target-not-offered',/本轮后续行动未能执行：模型选择了本轮没有提供/],
  ['resource-paused','episode-time-limit',/本轮资源暂停，保留原探索/],
  ['completed','episode-step-limit',/本段探索达到步骤边界，并非 Life 主动结束/]
 ]
 for(const [continuationState,continuationResultCode,pattern] of cases){
  const rows=buildLifeTimeline({now:t+3000,days:2,lifeDecisions:[{...base,continuationState,continuationResultCode}],explorationEvidence:evidence})
  const row=rows.find(x=>x.type==='life-read')
  assert.equal(row.bvid,BV)
  assert.match(row.detail,pattern)
  assert.doesNotMatch(row.detail,/未记录继续观察画面|已看完|未听原声/)
 }
})
test('continuation stages survive the actual account-scoped journal, reject unknown values and preserve legacy records',()=>{
 const dir=mkdtempSync(join(tmpdir(),'dsh-life-stage-'))
 try{
  let account='a'.repeat(16)
  const events=createLifeAgentEvents({stateDir:dir,getAccountTag:()=>account,now:()=>t+100})
  for(const [continuationState,continuationResultCode] of [['continued','step-verified'],['life-ended','fish-chose-rest'],['not-started','no-eligible-action'],['blocked','target-not-offered'],['completed','episode-step-limit'],['unknown','model-unavailable']]){
   events.recordDecision({action:'inspect_exploration',mode:'active',result:'verified-metadata',verifiedReadKind:'video-metadata',continuationState,continuationResultCode})
  }
  assert.deepEqual(events.status().timeline.map(x=>x.continuationState),['','completed','blocked','not-started','life-ended','continued'])
  // An arbitrary unverified action must never be upgraded to a verified video read.
  events.recordDecision({action:'skip',mode:'active',result:'voluntary-rest',verifiedReadKind:'video-metadata',continuationState:'completed'})
  assert.equal(events.status().timeline[0].continuationState,'')
  for(const [action,result] of [['resume_episode','episode-continued'],['browse_home','verified-home-candidates'],['inspect_creator_space','verified-creator-videos']]){
   events.recordDecision({action,result,mode:'active',continuationState:'resource-paused',continuationResultCode:'episode-time-limit'})
   const actual=events.status().timeline[0];assert.equal(actual.continuationState,'resource-paused');assert.equal(actual.continuationResultCode,'episode-time-limit');assert.equal(actual.verifiedReadKind,'');assert.equal(actual.followupQueued,false)
  }
  events.recordDecision({action:'resume_episode',result:'fish-chose-to-stop',mode:'active',continuationState:'completed',continuationResultCode:'fish-chose-to-stop'})
  const ended=events.status().timeline[0];assert.equal(ended.continuationState,'completed');assert.equal(ended.continuationResultCode,'fish-chose-to-stop');assert.equal(ended.verifiedReadKind,'');assert.equal(ended.followupQueued,false)
  account='b'.repeat(16)
  assert.equal(events.status().timeline.length,0,'a different account cannot see the original decision states')
 }finally{rmSync(dir,{recursive:true,force:true})}
})

test('dev147 创作者探索必须来自真实 continuation，不能使用时间最近的另一创作者',()=>{
 const ref='a'.repeat(16),other='b'.repeat(16),at=t+5000
 const decision={at,mode:'active',action:'inspect_creator_space',result:'verified-creator-videos',continuation:ref}
 const correct={at:at-300,action:'inspect-creator-space',episodeRef:ref,bvid:BV,creatorUid:'123'}
 const wrong={at:at-1,action:'inspect-creator-space',episodeRef:other,bvid:'BV1abcde9999',creatorUid:'456'}
 const rows=buildLifeTimeline({now:at+500,lifeDecisions:[decision],explorationEvidence:[correct,wrong]})
 assert.ok(rows.some(x=>x.creatorUid==='123'));assert.ok(!rows.some(x=>x.creatorUid==='456'))
 const unknown=buildLifeTimeline({now:at+500,lifeDecisions:[{...decision,continuation:''}],explorationEvidence:[correct,wrong]})
 assert.ok(!unknown.some(x=>x.creatorUid||x.bvid))
})
test('dev147 观察画面使用同一回执提供的图库 ID',()=>{
 const ref='a'.repeat(16),gallery='b'.repeat(32),at=t+5000
 const rows=buildLifeTimeline({now:at+500,explorationEvidence:[{action:'observe-video',at,bvid:BV,episodeRef:ref,frameCount:4,visualGalleryId:gallery}]})
 assert.equal(rows.find(x=>x.type==='life-visual')?.visualGalleryId,gallery)
})

// Real owner receipts are per-operation, unlike the aggregate selection ledger.
test('owner watch diary keeps exact gallery IDs across repeated BV and metadata-only read',()=>{
 const at=t+1000,day='2026-11-11',base={bvid:BV,day,title:'同一视频'}
 const rows=buildLifeTimeline({now:at+5000,watched:[{...base,status:'主 Session 指定观看',observedAt:at+200}],ownerWatches:[
   {...base,observationId:'a'.repeat(32),observedAt:at,visualGalleryId:'d'.repeat(32)},
   {...base,observationId:'b'.repeat(32),observedAt:at+100,visualGalleryId:'e'.repeat(32)},
   {...base,observationId:'c'.repeat(32),observedAt:at+200,visualGalleryId:''}]})
 const watches=rows.filter(x=>x.label==='主人指定查看视频')
 assert.equal(watches.length,3)
 assert.equal(watches.find(x=>x.id==='owner-watch:'+'a'.repeat(32)).visualGalleryId,'d'.repeat(32))
 assert.equal(watches.find(x=>x.id==='owner-watch:'+'b'.repeat(32)).visualGalleryId,'e'.repeat(32))
 assert.equal(watches.find(x=>x.id==='owner-watch:'+'c'.repeat(32)).visualGalleryId,undefined)
})

test('focus diary and original watch use separate exact galleries without erasing older aggregate watch',()=>{
 const at=t+1000,day='2026-11-11',base={bvid:BV,day,title:'同一视频'};
 const rows=buildLifeTimeline({now:at+5000,watched:[{...base,status:'主 Session 指定观看',observedAt:at}],ownerWatches:[{...base,observationId:'b'.repeat(32),observationKind:'focus',observedAt:at+100,visualGalleryId:'e'.repeat(32)}]});
 assert.equal(rows.filter(x=>x.label==='主人指定查看视频').length,1);
 const focus=rows.find(x=>x.label==='主 Session 补看视频');assert.equal(focus.visualGalleryId,'e'.repeat(32));assert.equal(focus.detail,'主 Session 局部补看 · 本次画面回执已保存');
})


test('a real local abandonment after resume is an ended exploration, not a reading receipt',()=>{
 const rows=buildLifeTimeline({now:t+5000,lifeDecisions:[{at:t+1000,mode:'active',action:'resume_episode',result:'fish-chose-to-stop',continuationState:'completed',continuationResultCode:'fish-chose-to-stop'}]})
 assert.ok(rows.some(x=>x.label==='结束探索'))
 assert.ok(!rows.some(x=>x.type==='life-read'||x.type==='life-visual'))
})

test('resumed episode with unavailable continuation model projects technical interruption, not voluntary stop',()=>{
 const dir=mkdtempSync(join(tmpdir(),'dsh-life-resume-pause-'))
 try{
  const events=createLifeAgentEvents({stateDir:dir,getAccountTag:()=> 'a'.repeat(16),now:()=>t+100})
  events.recordDecision({action:'resume_episode',mode:'active',result:'episode-considered',continuationState:'blocked',continuationResultCode:'model-unavailable'})
  const decisions=events.status().timeline
  const row=buildLifeTimeline({now:t+5000,lifeDecisions:decisions}).find(x=>x.type==='life-consider')
  assert.equal(row.label,'探索暂停');assert.match(row.title,/模型调用未完成/);assert.match(row.detail,/并非自主结束/)
  assert.equal(decisions[0].verifiedReadKind,'');assert.equal(decisions[0].followupQueued,false)
  const legacy=buildLifeTimeline({now:t+5000,lifeDecisions:[{at:t+100,mode:'active',action:'resume_episode',result:'episode-considered'}]}).find(x=>x.type==='life-consider')
  assert.equal(legacy.label,'探索回顾');assert.doesNotMatch(legacy.detail,/模型不可用/)
 }finally{rmSync(dir,{recursive:true,force:true})}
})

test('legacy exact target and unique execution interval recover only actual original operations, not time or BV guesses',()=>{
 const id='a'.repeat(16),rootRef='b'.repeat(16),actionRef='c'.repeat(16),metaRef='d'.repeat(16)
 const step={at:t+20,action:'observe-video',traceEpisodeRef:id,episodeRef:'f'.repeat(16),bvid:BV,title:'同次真实观察',frameCount:2}
 const meta={at:t+6,action:'inspect-video',traceEpisodeRef:id,episodeRef:step.episodeRef,bvid:BV,title:'资料'}
 const events=[{type:'model-choice',at:t,action:'inspect_exploration',targetRef:id,actionRef:metaRef},
  {type:'action-start',at:t+1,action:'inspect_exploration',actionRef:metaRef},
  {type:'model-choice',at:t+10,action:'observe_video',actionRef},
  {type:'action-start',at:t+11,action:'observe_video',actionRef},
  {type:'action-result',at:t+21,action:'observe_video',actionRef,result:'visual-read-verified'},
  {type:'execution-result',at:t+30,action:'inspect_exploration',actionRef:metaRef,result:'verified-metadata'}]
 const run={mode:'active',thoughtFlow:{incomplete:false,events}}
 const build=(evidence,runOverride=run)=>buildLifeTimeline({now:t+100,explorationEvidence:evidence,lifeTraceRuns:[runOverride]})
 const exact=build([meta,step]);assert.equal(exact.find(x=>x.actionRef===actionRef)?.title,'同次真实观察');assert.equal(exact.find(x=>x.actionRef===metaRef)?.at,new Date(meta.at).toISOString())
 for(const [evidence,variant] of [
   [[{...step,traceEpisodeRef:rootRef}],run],
   [[step,{...step,at:step.at+1}],run],
   [[step],{...run,thoughtFlow:{...run.thoughtFlow,incomplete:true}}],
   [[step],{...run,thoughtFlow:{...run.thoughtFlow,events:events.filter(x=>x.type!=='action-start')}}],
   [[step],{...run,thoughtFlow:{...run.thoughtFlow,events:[...events,{type:'action-result',at:t+21,result:'branched-to-existing-episode'}]}}]
 ])assert.equal(build(evidence,variant).some(x=>x.actionRef===actionRef),false)
 // Original data are never rewritten by the repair.
 assert.equal(step.actionRef,undefined);assert.equal(meta.actionRef,undefined)
})

test('owner panorama preloads exact original trace endpoints omitted by ordinary journal cap without widening time or inferring an association',()=>{
 const old='a'.repeat(16),unrelated='b'.repeat(16),expired='c'.repeat(16),missing='d'.repeat(16)
 const row=(at,actionRef)=>({at,mode:'active',action:'execute_read',verifiedReadKind:'todo-read',result:'done',actionRef})
 const lifeDecisions=[row(t,old),{at:t+10,mode:'active',action:'reflect',result:'completed',actionRef:old},row(t+20,unrelated),row(t-8*86400000,expired),
  ...Array.from({length:160},(_,i)=>row(t+1000+i,(100+i).toString(16).padStart(16,'0')))]
 const events=[old,expired,missing].map(actionRef=>({type:'action-result',actionRef,at:t}))
 const opts={now:t+2000,days:7,limit:160,lifeDecisions,lifeTraceRuns:[{thoughtFlow:{events}}]}
 const ordinary=buildLifeTimeline(opts)
 assert.equal(ordinary.length,160);assert.ok(!ordinary.some(r=>r.actionRef===old))
 const preloaded=buildLifeTimeline({...opts,preloadTraceEndpoints:true})
 assert.equal(preloaded.length,162)
 assert.equal(preloaded.filter(r=>r.actionRef===old).length,2,'both real rows survive so an ambiguous reference cannot become unique')
 assert.ok(!preloaded.some(r=>[unrelated,expired,missing].includes(r.actionRef)))
 assert.deepEqual(preloaded.filter(r=>ordinary.some(x=>x.id===r.id)),ordinary)
})
test('owner panorama preloads exact selection receipt outside ordinary cap but leaves unrelated selections excluded',()=>{
 const day=new Date(t).toLocaleDateString('sv-SE')
 const entry=(bvid,at)=>({bvid,day,observedAt:at,selectedAt:at,picked:true,roundId:R,title:bvid})
 const old=entry(BV,t),other=entry('BV2abcde1234',t+10),newest=entry('BV3abcde1234',t+20)
 const selectionRef=videoSelectionReceiptRef(old)
 assert.ok(selectionRef)
 const opts={now:t+5000,days:7,limit:1,watched:[old,other,newest],lifeTraceRuns:[{thoughtFlow:{events:[{type:'context-evidence',kind:'video-selection',selectionRef,at:t}]}}]}
 assert.deepEqual(buildLifeTimeline(opts).map(r=>r.bvid),[newest.bvid])
 const result=buildLifeTimeline({...opts,preloadTraceEndpoints:true})
 assert.deepEqual(result.map(r=>r.bvid),[newest.bvid,old.bvid])
 assert.equal(result[1].selectionRef,selectionRef)
})
