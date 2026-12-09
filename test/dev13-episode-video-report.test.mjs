import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createLifeOpportunities} from '../lib/life-opportunities.mjs'
import {discussionAccountTag} from '../lib/video-discussion-diagnostics.mjs'
import {projectEpisodeVideoReport,readEpisodeVideoReport} from '../lib/video-round-funnel.mjs'
import {dayKey} from '../lib/state.mjs'
import {runInNewContext} from 'node:vm'

const START=new Date(2026,11,6,12).getTime(),DAY=dayKey(new Date(START))
const A={dedeuserid:'1234567',sessdata:'fixture-a'},B={dedeuserid:'7654321',sessdata:'fixture-b'}
const BV='BV1abcde1234',NEXT='BV1abcde1235',OTHER='BV1abcde1236',ROUND='a'.repeat(24)
const video=(bvid)=>({bvid,title:'公开视频 '+bvid})
const fixture=fn=>{
 const dir=mkdtempSync(join(tmpdir(),'fish-episode-report-'));let cred=A,t=START,generation=1
 const scope=()=>discussionAccountTag(cred)
 const store=createLifeOpportunities({stateDir:dir,getCredential:()=>cred,now:()=>t})
 const report=(extra={})=>readEpisodeVideoReport({day:DAY,now:t,reportLevel:'full',getAccountTag:scope,getAccountGeneration:()=>generation,
  readEvidence:()=>store.timelineEvidence({days:90,limit:300,day:DAY}),...extra})
 const open=()=>store.beginHomeDiscovery(ROUND,{ok:true,verified:true,videos:[video(BV)]},scope())
 const refresh=id=>store.browseHomeMore(id,{ok:true,verified:true,videos:[video(BV),video(NEXT)]},scope())
 try{return fn({dir,store,scope,report,open,refresh,advance:()=>{t+=1000},switchAccount:()=>{cred=B;generation++},bumpGeneration:()=>generation++})}
 finally{rmSync(dir,{recursive:true,force:true})}
}

test('canonical homepage snapshots retain original and fresh candidates rather than the merged menu',()=>fixture(x=>{
 const opened=x.open();assert.equal(opened.ok,true);x.advance()
 assert.equal(x.refresh(opened.id).added,1)
 const rows=x.store.timelineEvidence({days:1})
 assert.deepEqual(rows.map(r=>[r.action,r.relatedVideos.map(v=>v.bvid)]),[['browse-home',[BV]],['browse-home-more',[NEXT]]])
 const report=x.report();assert.equal(report.state,'available');assert.equal(report.counts.homeSteps,2)
 assert.equal(report.counts.retainedCandidateVideos,2);assert.equal(report.counts.candidateStepsWithoutSnapshot,0)
 assert.equal(report.counts.visualVideos,0);assert.doesNotMatch(JSON.stringify(report),/BV1abcde|fixture-a|1234567|pickedCount|exitCode/)
 // A replayed GET reads the same ledger, with no additional step or file.
 assert.deepEqual(x.report(),report);assert.equal(x.store.timelineEvidence({days:1}).length,2)
 x.switchAccount();assert.equal(x.report().state,'no-retained-evidence');assert.deepEqual(x.store.timelineEvidence({days:1}),[])
}))

test('legacy merged home menus cannot be attributed to individual historical reads',()=>fixture(x=>{
 const opened=x.open();x.advance();x.refresh(opened.id)
 const file=join(x.dir,'life-opportunities',x.scope()+'.json'),data=JSON.parse(readFileSync(file,'utf8'))
 for(const s of data.intentions[0].episodeHistory)delete s.videos
 writeFileSync(file,JSON.stringify(data))
 const rows=x.store.timelineEvidence({days:1});assert.equal(rows.length,2)
 assert.ok(rows.every(r=>!r.relatedVideos))
 const report=x.report();assert.equal(report.counts.homeSteps,2);assert.equal(report.counts.candidateStepsWithoutSnapshot,2)
 assert.equal(report.counts.retainedCandidateVideos,0);assert.match(report.text,/没有可核验的具体候选快照/)
}))

test('an unmodified legacy opening menu remains readable; unknown and off never fabricate zero activity',()=>fixture(x=>{
 x.open();const file=join(x.dir,'life-opportunities',x.scope()+'.json'),data=JSON.parse(readFileSync(file,'utf8'))
 delete data.intentions[0].episodeHistory[0].videos;writeFileSync(file,JSON.stringify(data))
 assert.deepEqual(x.store.timelineEvidence({days:1})[0].relatedVideos.map(v=>v.bvid),[BV])
 let read=0
 assert.equal(x.report({reportLevel:'off',readEvidence:()=>{read++;throw Error('not needed')}}).state,'disabled');assert.equal(read,0)
 assert.equal(x.report({getAccountTag:()=>''}).state,'unavailable')
 assert.equal(x.report({readEvidence:()=>{const rows=x.store.timelineEvidence({days:1});x.bumpGeneration();return rows}}).state,'unavailable')
 writeFileSync(file,'{bad json');assert.equal(x.report().state,'unavailable')
}))

test('day report distinguishes distinct public BV receipts, repeated steps, incomplete visuals and other days',()=>{
 const step=(action,bvid,extra={})=>({action,bvid,at:START,...extra})
 const report=projectEpisodeVideoReport([
  step('search','',{relatedVideos:[video(BV),video(NEXT)]}),step('browse-home','',{homeReceipt:'verified-home-candidates',relatedVideos:[video(BV)]}),
  step('inspect-video',BV),step('inspect-video',BV),step('inspect-creator-space',BV),step('inspect-video-discussion',BV),
  step('observe-video',BV,{frameCount:2}),step('observe-video',BV,{frameCount:3}),step('observe-video',NEXT),
  step('observe-video',OTHER,{frameCount:2,at:START+1}),step('inspect-video',OTHER,{at:START-86400000}),
  step('episode-chapter',OTHER),step('life-write-verified',OTHER),step('inspect-video','not-a-bv')
 ],{day:DAY,now:START})
 assert.deepEqual(report.counts,{homeSteps:1,searchSteps:1,metadataSteps:2,creatorSteps:1,discussionSteps:1,visualSteps:2,
  retainedCandidateVideos:2,candidateStepsWithoutSnapshot:0,metadataVideos:1,discussionVideos:1,visualVideos:1,
  nativeHomeSteps:1,legacyHomeSelectionSteps:0,unknownHomeSteps:0,legacyHomeSelectedVideos:0,discussionRowsRead:0,discussionStepsWithoutCount:1,visualFrames:5,subtitleSteps:0,asrSteps:0,visualStepsWithoutSpeechReceipt:2,
  contentEvidenceVideos:0,subtitleVideos:0,asrVideos:0,nonemptyDiscussionVideos:0,candidateVideosWithoutRetainedContentEvidence:2})
 assert.match(report.text,/不是完整工具调用漏斗/);assert.doesNotMatch(report.text,/BV1abcde/)
 assert.equal(projectEpisodeVideoReport([],{day:DAY,now:START}).state,'no-retained-evidence')
})

test('the original report route exposes the separate projection without substituting the old file or writing a report',()=>{
 const index=readFileSync(new URL('../index.js',import.meta.url),'utf8')
 const route=index.slice(index.indexOf("path === '/api/bili-duty/report'"),index.indexOf("path === '/api/bili-duty/open'"))
 assert.match(route,/readEpisodeVideoReport\(\{day,reportLevel:cfg\.reportLevel/)
 assert.match(route,/getAccountTag:trustedLifeAccountTag,getAccountGeneration:\(\)=>accountBinding\.generation\(\)/)
 assert.match(route,/lifeOpportunities\.timelineEvidence\(\{days:90,limit:300,day\}\)/)
 assert.match(route,/\{ ok: true, day, exists, file, text, episodeReport \}/)
 assert.doesNotMatch(route,/writeFile|appendFile|unlinkSync/)
})


test('day-specific timeline selects the requested date before applying the existing row limit',()=>fixture(x=>{
 const old=x.open();assert.equal(old.ok,true)
 // Use real account-scoped ledger and unchanged global row limit. Add a newer
 // retained history row on the next local day to reproduce displacement.
 const file=join(x.dir,'life-opportunities',x.scope()+'.json'),data=JSON.parse(readFileSync(file,'utf8'))
 const original=data.intentions[0],later=structuredClone(original)
 later.id='b'.repeat(24);later.episodeHistory[0].at=START+86400000;later.episodeHistory[0].videos=[video(NEXT)];later.videos=[video(NEXT)]
 data.intentions.push(later);writeFileSync(file,JSON.stringify(data))
 // A separate reader observes the same retained ledger after the later event.
 const laterStore=createLifeOpportunities({stateDir:x.dir,getCredential:()=>A,now:()=>START+86400000})
 assert.equal(laterStore.timelineEvidence({days:90,limit:1})[0].relatedVideos[0].bvid,NEXT)
 assert.equal(laterStore.timelineEvidence({days:90,limit:1,day:DAY})[0].relatedVideos[0].bvid,BV)
 assert.equal(laterStore.timelineEvidence({days:90,limit:1,day:'1900-01-01'}).length,0)
}))


test('native report preserves the exact old selection source and known discussion row counts after further steps',()=>fixture(x=>{
 const old=x.store.beginHomeExploration('b'.repeat(24),[{...video(OTHER),picked:true}],x.scope());assert.equal(old.ok,true)
 const opened=x.open();assert.equal(opened.ok,true);x.advance()
 assert.equal(x.store.completeExploration(old.id,OTHER,{ok:true,bvid:OTHER,title:video(OTHER).title},x.scope()).ok,true)
 assert.equal(x.store.completeExploration(opened.id,BV,{ok:true,bvid:BV,title:video(BV).title},x.scope()).ok,true)
 assert.equal(x.store.inspectVideoDiscussion(old.id,{ok:true,verified:true,bvid:OTHER,count:0},x.scope()).ok,true)
 assert.equal(x.store.inspectVideoDiscussion(opened.id,{ok:true,verified:true,bvid:BV,count:3},x.scope()).ok,true)
 const report=x.report(),c=report.counts
 assert.equal(c.nativeHomeSteps,1);assert.equal(c.legacyHomeSelectionSteps,1);assert.equal(c.retainedCandidateVideos,1);assert.equal(c.legacyHomeSelectedVideos,1)
 assert.equal(c.discussionRowsRead,3);assert.equal(c.discussionSteps,2);assert.equal(c.discussionStepsWithoutCount,0)
 const file=join(x.dir,'life-opportunities',x.scope()+'.json'),data=JSON.parse(readFileSync(file,'utf8'))
 for(const row of data.intentions)for(const step of row.episodeHistory){delete step.homeReceipt;delete step.discussionCount}
 writeFileSync(file,JSON.stringify(data));const legacy=x.report().counts
 assert.equal(legacy.unknownHomeSteps,2);assert.equal(legacy.nativeHomeSteps,0);assert.equal(legacy.legacyHomeSelectionSteps,0)
 assert.equal(legacy.retainedCandidateVideos,0);assert.equal(legacy.discussionStepsWithoutCount,2)
}))

test('native-only report executes the original authenticated route without accessing legacy report files',async()=>fixture(x=>{
 const opened=x.open();assert.equal(opened.ok,true)
 const index=readFileSync(new URL('../index.js',import.meta.url),'utf8')
 const route=index.slice(index.indexOf("    if (req.method === 'GET' && path === '/api/bili-duty/report')"),index.indexOf('    // 「打开文件夹」'))
 const response=runInNewContext(`(()=>{${route}})()`,{
  req:{method:'GET'},path:'/api/bili-duty/report',url:new URL('http://fixture/api/bili-duty/report?episodeOnly=1&day='+DAY),
  dayKey:()=>DAY,cfg:{reportLevel:'full'},trustedLifeAccountTag:x.scope,accountBinding:{generation:()=>1},lifeOpportunities:x.store,
  readLifeDiagnostic:(_name,fn)=>fn(),readEpisodeVideoReport:args=>readEpisodeVideoReport({...args,now:START}),
  sendJson:(_res,status,data,headers)=>({status,data,headers}),res:{},
  join(){assert.fail('native-only request must not access legacy report path')},existsSync(){assert.fail('native-only request must not inspect legacy report files')},readFileSync(){assert.fail('native-only request must not read legacy report text')}
 })
 assert.equal(response.status,200);assert.equal(response.data.episodeReport.state,'available');assert.equal(response.data.day,DAY)
 assert.equal(response.headers['cache-control'],'no-store');assert.equal(Object.hasOwn(response.data,'file'),false);assert.equal(Object.hasOwn(response.data,'text'),false)
}))

test('production report controls render real state and discard outdated date/navigation responses',async()=>{
 const js=readFileSync(new URL('../lib/management-console.js',import.meta.url),'utf8')
 const html=readFileSync(new URL('../lib/management-console.html',import.meta.url),'utf8')
 for(const id of ['episode-report-day','episode-report-load','episode-report-result'])assert.match(html,new RegExp('id="'+id+'"'))
 const part=js.slice(js.indexOf('  let episodeReportEpoch=0;'),js.indexOf('  let reportEpoch=0,reportSummary=null;'))
 const mk=()=>({value:'',children:[],attrs:{},events:{},replaceChildren(...x){this.children=x},setAttribute(k,v){this.attrs[k]=v},removeAttribute(k){delete this.attrs[k]},addEventListener(k,v){this.events[k]=v}})
 const nodes=Object.fromEntries(['episode-report-day','episode-report-load','episode-report-result'].map(id=>[id,mk()])),calls=[]
 const sandbox={active:'reports',navigationScope:{},$:id=>nodes[id],node:(tag,text,cls)=>({tag,text,cls}),encodeURIComponent,
  request:(path,body,opts)=>new Promise((resolve,reject)=>calls.push({path,body,opts,resolve,reject}))}
 const load=runInNewContext(part+'\nloadEpisodeReport',sandbox),out=nodes['episode-report-result'],date=nodes['episode-report-day']
 const first=load();assert.equal(calls[0].path,'/report?episodeOnly=1');assert.equal(calls[0].body,undefined);assert.equal(out.attrs['aria-busy'],'true')
 date.value='2026-12-05';date.events.change();const second=load();assert.equal(calls[1].path,'/report?episodeOnly=1&day=2026-12-05')
 calls[0].resolve({day:DAY,episodeReport:{state:'available',text:'old date'}});await first;assert.equal(out.attrs['aria-busy'],'true')
 calls[1].resolve({day:'2026-12-05',episodeReport:{state:'available',text:'#### 真回执\n<em>text</em>'}});await second
 assert.deepEqual(out.children.map(x=>x.text),['宿主日期：2026-12-05 · 读取时账号的保留回执','真回执','<em>text</em>']);assert.equal(out.attrs['aria-busy'],undefined)
 const disabled=load();calls[2].resolve({episodeReport:{state:'disabled'}});await disabled;assert.equal(out.children[0].text,'报告已关闭。')
 const error=load();calls[3].reject(Error('fixture'));await error;assert.equal(out.children[0].text,'探索报告读取失败，请重试。')
 const stale=load();sandbox.active='home';sandbox.navigationScope={};date.events.change();calls[4].resolve({day:DAY,episodeReport:{state:'available',text:'must not render'}});await stale
 assert.equal(out.children[0].text,'尚未读取报告。')
})

test('native report counts only retained visual-step text provenance, separately from frames',()=>{
 const step=(speechSource)=>({action:'observe-video',bvid:BV,at:START,frameCount:2,speechSource})
 const report=projectEpisodeVideoReport([step('official-subtitles'),step('machine-asr'),step(undefined),step('unknown')],{day:DAY,now:START})
 assert.equal(report.counts.subtitleSteps,1);assert.equal(report.counts.asrSteps,1);assert.equal(report.counts.visualStepsWithoutSpeechReceipt,2)
 assert.equal(report.counts.visualFrames,8);assert.match(report.text,/机器转写不代表听过原声/)
})


test('retained content funnel deduplicates verified speech and nonempty discussion by BV, without inferring missing reads',()=>{
 const step=(action,bvid,extra={})=>({action,bvid,at:START,...extra})
 const report=projectEpisodeVideoReport([
  step('browse-home','',{homeReceipt:'verified-home-candidates',relatedVideos:[video(BV),video(NEXT),video(OTHER)]}),
  step('inspect-video-discussion',BV,{discussionCount:2}),step('inspect-video-discussion',BV,{discussionCount:1}),
  step('inspect-video-discussion',NEXT,{discussionCount:0}),step('inspect-video-discussion',OTHER),
  step('observe-video',BV,{frameCount:2,speechSource:'official-subtitles'}),
  step('observe-video',BV,{frameCount:3,speechSource:'machine-asr'}),
  step('observe-video',NEXT,{frameCount:2,speechSource:'machine-asr'}),
  step('observe-video',OTHER,{speechSource:'official-subtitles'}),
  step('observe-video',OTHER,{frameCount:2,speechSource:'official-subtitles',at:START-86400000})
 ],{day:DAY,now:START});const c=report.counts
 assert.equal(c.contentEvidenceVideos,2);assert.equal(c.subtitleVideos,1);assert.equal(c.asrVideos,2)
 assert.equal(c.nonemptyDiscussionVideos,1);assert.equal(c.candidateVideosWithoutRetainedContentEvidence,1)
 assert.match(report.text,/不能据此推断未曾读取/);assert.doesNotMatch(report.text,/BV1abcde/)
})
