import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,rm,readFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createCommentInteract} from '../lib/comment-interact.mjs'
import {commentEngagementContext} from '../lib/comment-engagement-context.mjs'
import {createSocialInteractionRhythm} from '../lib/social-interaction-rhythm.mjs'
import {createEmbeddingMemoryIndex} from '../lib/embedding-memory-index.mjs'
const T=Date.parse('2026-01-02T12:00:00Z'), BV='BV1abcdEFG12', BV2='BV1abcdEFG13', account='900', source='intention:'+'a'.repeat(24)+':discussion'
const fixture=async f=>{const dir=await mkdtemp(join(tmpdir(),'dsh-provenance-'));try{await f(dir)}finally{await rm(dir,{recursive:true,force:true})}}
const top=(id,uid,text)=>({rpid:id,mid:uid,content:text,time:Math.floor(T/1000)})
const c1=top('800','333','这个音乐很好听'),c2=top('801','334','这个画面很有趣'),c3=top('802','335','这是另一个作品')
function setup(dir,{choose=()=>({action:'reply',messages:['确实挺有意思']}),sendHook=()=>{}}={}){
 const cfg={watchReplies:true,watchTop:false,watchAt:false,allowGeneralReplies:true,allowLifeSelectedDiscussion:true,replyPerPoll:20,replyPerDay:50,globalDailyLimit:100,topCount:12,p6Comment:true}
 const calls=[],sent=[],silences=[],inbound=[],incoming=[]
 const engine=()=>createCommentInteract({dataDir:dir,getConfig:()=>cfg,selfUid:async()=>account,now:()=>T,
  getNotifications:async()=>({data:{items:incoming}}),getOwnComments:()=>({top:['777'],nested:[]}),getVideos:async()=>[],getComments:async bvid=>({comments:bvid===BV?[c1,c2]:[c3]}),
  getVideoContext:async bvid=>({text:'已核验的视频资料',usable:true,verifiedVideo:{bvid,title:'作品'}}),
  generateReply:async req=>{calls.push(req);return choose(req,cfg,calls.length)},
  onIncoming:async req=>{inbound.push(req)},onDeliberateSilence:async req=>{silences.push(req)},
  send:async req=>{sent.push(req);sendHook(req);return {ok:true,rpid:String(9000+sent.length)}},logger:{warn(){},error(){}}})
 const offer=(eng,bvid,comments,selectedRpid=comments[0]?.rpid)=>eng.offerLifeSelectedDiscussion({bvid,comments,selectedRpid,accountUid:account,sourceId:source,isCurrent:()=>true})
 const notice=()=>({user:{mid:123,uname:'观众'},item:{business_id:1,subject_id:987,source_id:'700',root_id:'777',uri:`https://www.bilibili.com/video/${BV}`,source_content:'你觉得如何？',source_time:Math.floor(T/1000)}})
 return {cfg,calls,sent,silences,inbound,incoming,engine,offer,notice}
}
test('真实主动讨论候选保留非入站语境，后续候选看到前次已确认回复且沉默不伪造拒联',()=>fixture(async dir=>{
 const f=setup(dir,{choose:(req,cfg,n)=>n===1?{action:'reply',messages:['确实挺有意思']}:{action:'skip',messages:[]}})
 const e=f.engine();await e.poll();assert.equal((await f.offer(e,BV,[c1,c2],c1.rpid)).queued,1);assert.equal((await f.offer(e,BV,[c1,c2],c2.rpid)).queued,1);assert.equal((await f.offer(e,BV2,[c3])).queued,1)
 const r=await e.poll();assert.equal(r.sent,1);assert.equal(f.calls.length,3)
 assert.ok(f.calls.every(req=>req.trigger==='scheduled'&&req.todoIntake===false));assert.ok(f.calls.every(req=>req.engagementContext.includes('主动阅读公开讨论')))
 assert.match(f.calls[1].engagementContext,/本账号已确认后台公开回复：近30分钟 1 次（主动讨论 1 次）/)
 assert.match(f.calls[1].engagementContext,/本视频分别 1 次、1 次/);assert.match(f.calls[2].engagementContext,/本视频分别 0 次、0 次/)
 assert.equal(f.silences.length,0);assert.equal(f.inbound.length,0);assert.equal(f.sent[0].incomingAt,undefined)
 const db=JSON.parse(await readFile(join(dir,'comment-interact-state.json'),'utf8'));assert.equal(db.replyRecords.length,1)
}))
test('原自动社交发送许可撤销后，积压讨论不进入模型；真实通知仍走入站选择',()=>fixture(async dir=>{
 const f=setup(dir),e=f.engine();await e.poll();assert.equal((await f.offer(e,BV,[c1])).queued,1)
 f.cfg.allowLifeSelectedDiscussion=false;assert.equal((await f.offer(e,BV2,[c3])).ok,false);f.incoming.push(f.notice());assert.equal((await f.engine().poll()).sent,1)
 assert.equal(f.calls.length,1);assert.equal(f.calls[0].trigger,'incoming');assert.equal(f.calls[0].todoIntake,true);assert.equal(f.sent[0].incomingAt,T);assert.equal(f.inbound.length,1)
}))
test('模型调用期间撤回原自动社交发送授权，不派发主动讨论草稿',()=>fixture(async dir=>{
 const f=setup(dir,{choose:(req,cfg)=>{cfg.allowLifeSelectedDiscussion=false;return {action:'reply',messages:['确实挺有意思']}}}),e=f.engine();await e.poll();assert.equal((await f.offer(e,BV,[c1])).queued,1)
 assert.equal((await e.poll()).sent,0);assert.equal(f.calls.length,1);assert.equal(f.sent.length,0)
}))
test('交流汇总只投影同账号原回复事实，精确匹配 BV 与 aid 定位的同一评论根',()=>{
 const r=commentEngagementContext({uid:'333',bvid:BV,threadKey:'987:800',nowMs:T,replyRecords:[
  {uid:'333',bvid:BV,threadKey:BV+':800',scope:'top',at:T-1,recipientComment:'PRIVATE_MARKER'},
  {uid:'334',bvid:BV,threadKey:BV+':801',scope:'top',at:T-2},
  {uid:'333',bvid:BV2,threadKey:BV2+':800',scope:'top',at:T-3},
  {uid:'333',bvid:BV,threadKey:BV+':802',scope:'self-nested',at:T-60*60_000},
  {uid:'333',bvid:BV,threadKey:BV+':800',scope:'top',at:T+1},
  {uid:'333',bvid:BV,threadKey:BV+':800',scope:'top',at:T-3*60*60_000}]})
 assert.equal(r.recent30m,1);assert.equal(r.recent2h,1);assert.equal(r.accountRecent30m,3);assert.equal(r.accountRecent2h,4);assert.equal(r.postRecent30m,2);assert.equal(r.postRecent2h,3);assert.equal(r.discussionRecent30m,3);assert.doesNotMatch(r.text,/PRIVATE_MARKER|334|801|BV1abcd/)
})
test('宿主评论发送不把自主讨论的已核验目标当成入站节奏豁免',()=>fixture(async dir=>{
 const text=await readFile(new URL('../index.js',import.meta.url),'utf8');const normalized=text.replace(/\r\n/g,'\n');const block=normalized.slice(normalized.indexOf('    send: async (req) => {\n      // Stable source'),normalized.indexOf('  let receiveProtection=null'))
 assert.equal((block.match(/verifiedReply:\(\(intention\?\.ok===true&&!req\.manual&&\['notice','at'\]\.includes\(req\.kind\)&&Number\.isSafeInteger\(req\.incomingAt\)&&req\.incomingAt>0\)\|\|humanVerifiedRetry\)/g)||[]).length,2)
 const rhythm=createSocialInteractionRhythm({dataDir:dir,getAccountUid:()=>account,now:()=>T,crossChannelMinutes:30});const dm=rhythm.reserve({uid:'333',channel:'dm'});assert.equal(dm.ok,true);rhythm.settle(dm.id,{outcome:'sent',receiptId:'local-test-dm'})
 assert.equal(rhythm.reserve({uid:'333',channel:'comment',verifiedReply:false}).reason,'cross-channel-cooldown');assert.equal(rhythm.reserve({uid:'333',channel:'comment',verifiedReply:true}).ok,true)
}))
test('派生索引的截断及原孤立代理字符不会令整个 Embedding 请求无效，合法表情保留',()=>fixture(async dir=>{
 const docs=[],queries=[];const provider={embedDocuments:async rows=>{for(const row of rows){assert.equal(row.isWellFormed(),true);docs.push(row)}return rows.map(()=>[1,0])},embedQuery:async q=>{assert.equal(q.isWellFormed(),true);queries.push(q);return [1,0]}}
 const index=createEmbeddingMemoryIndex({dataDir:dir,provider,dimension:2,modelId:'fixture',logger:{warn(){}}})
 const rows=[{id:'a',text:'音乐'+'字'.repeat(4997)+'🐟尾'},{id:'b',text:'🐟正常字符\ud800音乐'}]
 assert.equal((await index.rebuild(rows)).ok,true);assert.equal(docs.length,2);assert.ok(docs[1].startsWith('🐟'));assert.equal(rows[1].text.isWellFormed(),false)
 const result=await index.search('字'.repeat(1799)+'🐟',rows,{readOnly:true});assert.equal(result.ready,true);assert.equal(queries.length,1);assert.equal(result.items.length,2)
}))
