import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createUniversalLifeEpisodes,lifeEpisodeCommentReceiptRef} from '../lib/life-universal-episodes.mjs'
import {buildLifeTimeline} from '../lib/life-timeline.mjs'

const T=Date.parse('2026-11-07T16:12:43Z'),BV='BV1aBcD2eF3G'
const receipt=(kind,at=T,evidence='platform-transaction-receipt')=>({at,mode:'active',action:'verified_write',result:'verified-action',verifiedActionKind:kind,verifiedEvidence:evidence})
const comment=(at=T,kind='reply')=>({time:new Date(at).toISOString(),bvid:BV,rpid:'323218031856',kind,snippet:'嫌完还是乖乖待在屏幕上',recipientName:'大肥鱼念念'})
const matchRef='a'.repeat(24),differentRef='b'.repeat(24)
const forbidden=/(平台发送事务|独立平台只读回查|原发送事务|已核验|回执|执行前|账本|内部反思已结算|视频 Agent|退出码)/

test('评论正文可见时，不再为同一条回复另造平台事务卡片',()=>{
 const rows=buildLifeTimeline({now:T+5000,days:1,lifeDecisions:[{...receipt('comment_reply'),commentReceiptRef:matchRef}],comments:[{...comment(),commentReceiptRef:matchRef}]})
 assert.equal(rows.length,1)
 assert.equal(rows[0].type,'comment')
 assert.equal(rows[0].label,'回复评论 · 已提交')
 assert.match(rows[0].title,/嫌完还是乖乖/)
 assert.doesNotMatch(JSON.stringify(rows),forbidden)
})

test('主评只合并同一提交回执，同毫秒的不同评论和无引用旧记录保留',()=>{
 const rows=buildLifeTimeline({now:T+86400_000,days:2,lifeDecisions:[{...receipt('video_comment',T),commentReceiptRef:matchRef},{...receipt('video_comment',T),commentReceiptRef:differentRef}],
   comments:[{...comment(T,'top'),commentReceiptRef:matchRef}]})
 assert.equal(rows.filter(x=>x.type==='comment').length,1)
 assert.equal(rows.filter(x=>x.type==='life-write').length,1)
 const later=buildLifeTimeline({now:T+86400_000,days:2,lifeDecisions:[receipt('video_comment',T)],comments:[comment(T+4*60_000,'top')]})
 assert.equal(later.filter(x=>x.type==='life-write').length,1)
 const wrongKind=buildLifeTimeline({now:T+5000,days:1,lifeDecisions:[{...receipt('video_comment'),commentReceiptRef:matchRef}],comments:[{...comment(T,'reply'),commentReceiptRef:matchRef}]})
 assert.equal(wrongKind.filter(x=>x.type==='life-write').length,1)
})

test('生产 Episode 使用真实提交 ID 匹配同账号手账，保留同毫秒另一视频评论',t=>{
 const stateDir=mkdtempSync(join(tmpdir(),'life-comment-diary-'));t.after(()=>rmSync(stateDir,{recursive:true,force:true}));
 const accountTag='a'.repeat(16),ledger=createUniversalLifeEpisodes({stateDir,getAccountTag:()=>accountTag,now:()=>T});
 const first=comment(T,'top'),second={...first,bvid:'BV1B3UjzSEdZ',rpid:'327812345409'};
 for(const row of [first,second])assert.ok(ledger.record({accountTag,sourceRef:'verified-video:'+row.bvid,
  receiptId:'bili-comment:'+row.rpid,action:'video_comment',kind:'video',owner:'life',channel:'video-agent',publicBvid:row.bvid}).ok);
 const opts={now:T,episodes:ledger.list({includeCommentReceiptRefs:true,publicBvids:[BV,second.bvid]})};
 const rows=buildLifeTimeline({...opts,comments:[{...first,commentReceiptRef:lifeEpisodeCommentReceiptRef(accountTag,first.rpid)}]});
 assert.equal(rows.length,2);assert.ok(rows.some(row=>row.type==='comment'&&row.bvid===BV));assert.ok(rows.some(row=>row.type==='life-action'&&row.bvid===second.bvid));
 assert.equal(buildLifeTimeline({...opts,comments:[{...first,commentReceiptRef:lifeEpisodeCommentReceiptRef('b'.repeat(16),first.rpid)}]}).length,3);
 assert.ok(ledger.list().every(episode=>episode.history.every(step=>!step.commentReceiptRef)));
})

test('评论明细缺席时只展示简短真实互动，不泄露内部回执信息',()=>{
 const rows=buildLifeTimeline({now:T+2000,lifeDecisions:[receipt('comment_reply'),receipt('dm_reply',T+1000),receipt('dynamic_post',T+1500)]})
 assert.equal(rows.length,3)
 assert.ok(rows.some(x=>x.title==='回复了别人的评论'))
 assert.ok(rows.some(x=>x.title==='回复了一条私信'))
 assert.ok(rows.some(x=>x.title==='发布了一条动态'))
 assert.doesNotMatch(JSON.stringify(rows),forbidden)
})

test('只读、反思、视频探索、心情仅展示生活行为，不显示审计与操作术语',()=>{
 const rows=buildLifeTimeline({now:T+2000,days:1,lifeDecisions:[
  {at:T,mode:'active',action:'inspect_opportunity',verifiedReadKind:'video-metadata',result:'verified-metadata'},
  {at:T+100,mode:'active',action:'reflect',result:'completed'}],
  videoRounds:[{ref:'a'.repeat(12),source:'life-agent',state:'completed',pickedCount:2,endedAt:T+200}],
  emotionHistory:[{at:T+300,mood:'joyful',label:'开心'}]})
 assert.equal(rows.length,3,'没有可信 BV 来源的核验不应成为匿名视频卡片')
 assert.equal(rows.filter(x=>x.type==='life-read').length,0)
 assert.ok(rows.some(x=>x.title==='这一轮挑中了 2 条视频'))
 assert.ok(rows.some(x=>x.title==='梳理了一次自己的想法'))
 assert.doesNotMatch(JSON.stringify(rows),forbidden)
})

test('资料核验有同一 Episode 的真实 BV 回执时才显示视频卡片',()=>{
 const ref='b'.repeat(16)
 const rows=buildLifeTimeline({now:T+2000,days:1,lifeDecisions:[
  {at:T,mode:'active',action:'inspect_exploration',verifiedReadKind:'video-metadata',result:'verified-metadata',continuation:ref}],
  explorationEvidence:[{action:'inspect-video',episodeRef:ref,at:T-100,bvid:BV,title:'可追溯的视频标题'}]})
 assert.equal(rows.length,1)
 assert.equal(rows[0].type,'life-read')
 assert.equal(rows[0].bvid,BV)
 assert.equal(rows[0].title,'可追溯的视频标题')
 assert.doesNotMatch(JSON.stringify(rows),forbidden)
})

test('未证实行动、模型意愿、仅平台受理仍然不能出现在生活时间线',()=>{
 const rows=buildLifeTimeline({now:T+3000,lifeDecisions:[
  {...receipt('comment_reply'),result:'accepted-unverified'},
  {...receipt('comment_reply'),failed:true},
  {...receipt('video_like'),mode:'shadow'},
  {...receipt('write_dynamic'),result:'verified-action'}]})
 assert.equal(rows.length,0)
})

test('管理页使用生活摘要，技术回执仍留在原始诊断与事务账本',()=>{
 const source=readFileSync(new URL('../lib/management-console.js',import.meta.url),'utf8')
 const timeline=readFileSync(new URL('../lib/life-timeline.mjs',import.meta.url),'utf8')
 const ledger=readFileSync(new URL('../lib/life-agent-events.mjs',import.meta.url),'utf8')
 assert.match(source,/最近 \${days} 天：视频探索 \${rounds.length} 轮/)
 assert.doesNotMatch(source,/已核验生活互动/)
 assert.match(ledger,/verifiedEvidence/) // original diagnostic evidence remains in the persistent ledger
 assert.match(timeline,/alreadyShownAsComment/)
})

test('shared link, fresh visual, cached visual and speech-only cards remain distinct',()=>{
 const rows=buildLifeTimeline({now:T+10000,lifeDecisions:[['inspect_shared_link','shared-link-inspected'],['observe_video','shared-video-visual-observed'],['observe_video','shared-video-cached-observation'],['observe_video','shared-video-speech-read'],['observe_video','shared-video-no-evidence']].map(([action,result],i)=>({at:T+i,mode:'active',action,result}))})
 assert.equal(rows.length,4);assert.deepEqual(new Set(rows.map(x=>x.label)),new Set(['公开分享','视频观察','视频回顾','视频文字']));assert.match(rows.find(x=>x.label==='视频文字').detail,/未核验画面/)
})


test('only a verified fresh shared observation exposes its own gallery reference in the diary',()=>{
 const ref='c'.repeat(32),base={at:T,mode:'active',action:'observe_video',visualGalleryId:ref}
 const rows=buildLifeTimeline({now:T+10000,lifeDecisions:[{...base,result:'shared-video-visual-observed'},{...base,at:T+1,result:'shared-video-cached-observation'},{...base,at:T+2,result:'shared-video-speech-read'},{...base,at:T+3,result:'shared-video-visual-observed',failed:true}]})
 assert.equal(rows.filter(r=>r.visualGalleryId).length,1)
 assert.equal(rows.find(r=>r.label==='视频观察').visualGalleryId,ref)
 assert.equal(rows.find(r=>r.label==='视频回顾').visualGalleryId,undefined)
})

test('recent diary uses the same five leading entries and discloses no diagnostic or account fields',async()=>{
 const {runInNewContext}=await import('node:vm')
 const source=readFileSync(new URL('../index.js',import.meta.url),'utf8')
 const start=source.indexOf("        if(url.searchParams.get('view')==='recent'){",source.indexOf("path === '/api/bili-duty/life-timeline'"))
 const end=source.indexOf('        const continuity=groupLifeTimeline(rows)',start)
 assert.ok(start>0&&end>start)
 const rows=Array.from({length:8},(_,i)=>({title:'手账'+i,label:'观察',day:'2026-12-29',at:T-i,detail:'private',uid:123,dateOnly:i===4}))
 const preview=runInNewContext('(timelineScope)=>{'+source.slice(start,end)+'}',{
  rows,res:{},url:new URL('http://localhost/life-timeline?days=7&view=recent'),
  lifePreviewRevision:()=>'current',timelineCurrent:()=>available,
  sendJson:(_,status,body,headers)=>({status,body,headers})
 })
 let available=true
 const data=preview('account')
 assert.equal(data.status,200);assert.equal(data.headers['cache-control'],'no-store')
 assert.deepEqual(Array.from(data.body.rows,r=>r.title),rows.slice(0,5).map(r=>r.title))
 assert.equal(data.body.rows[4].dateOnly,true)
 assert.doesNotMatch(JSON.stringify(data.body),/private|uid|detail/)
 rows.length=0;assert.equal(preview('account').body.rows.length,0)
 assert.equal(preview('').status,409)
 available=false;assert.equal(preview('account').status,409)
})
