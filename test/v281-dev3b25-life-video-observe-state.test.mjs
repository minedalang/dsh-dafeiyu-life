import test from 'node:test'
import assert from 'node:assert/strict'
import {createLiveLifeActivity} from '../lib/live-life-activity.mjs'

test('video visual observation is an explicit live state distinct from browsing',()=>{
 let now=1_800_000_000_000
 const live=createLiveLifeActivity({now:()=>now})
 const stop=live.start('video-observe','0123456789abcdef')
 const active=live.snapshot('0123456789abcdef').active
 assert.equal(active.some(x=>x.kind==='video-observe'),true)
 stop()
 assert.equal(live.snapshot('0123456789abcdef').active.some(x=>x.kind==='video-observe'),false)
})

test('management action tree reads live activity and distinguishes watching from understood',async()=>{
 const {readFileSync}=await import('node:fs')
 const ui=readFileSync('lib/management-console.js','utf8'),host=readFileSync('index.js','utf8')
 assert.match(ui,/\['observe_video','观看视频画面'\]/)
 assert.match(ui,/request\('\/live-activity',undefined,\{background\}\)/)
 assert.match(ui,/不代表已识图/)
 assert.match(host,/liveLifeActivity\.start\(\s*dryRun\?'video-observe-debug':'video-observe'/)
})


test('dev148 completed observations bind their own successful gallery receipts even when saves finish out of order',()=>{
 let now=1_800_000_000_000,changes=0
 const live=createLiveLifeActivity({now:()=>now,onChange:()=>changes++})
 const bvid='BV1234567890',scope='0123456789abcdef',a='a'.repeat(32),b='b'.repeat(32)
 const first=live.start('video-observe',scope,{bvid});now+=10;first()
 const second=live.start('video-observe',scope,{bvid});now+=10
 assert.equal(live.snapshot(scope).active[0].visualGalleryId,undefined)
 assert.equal(first.recordGallery({ok:false,id:a}),false)
 now+=10;second();assert.equal(second.recordGallery({ok:true,id:b}),true)
 assert.equal(first.recordGallery({ok:true,id:a}),true)
 assert.equal(first.recordGallery({ok:true,id:b}),false,'a receipt cannot replace an earlier saved gallery')
 assert.deepEqual(live.snapshot(scope).recent.map(x=>[x.bvid,x.visualGalleryId]),[[bvid,a],[bvid,b]])
 assert.deepEqual(live.snapshot('other').recent,[])
 const dm=live.start('dm',scope,{bvid});dm();assert.equal(dm.recordGallery({ok:true,id:a}),false)
 assert.ok(changes>=8)
})


test('failed observation is tied to exact activity and account without raw error or gallery proof',()=>{
 let now=1_800_000_000_000
 const live=createLiveLifeActivity({now:()=>now}),scope='0123456789abcdef',bvid='BV1234567890'
 const stop=live.start('video-observe',scope,{bvid});stop()
 assert.equal(stop.recordObservation({ok:false,status:'video_range_identity_mismatch',error:'private path'}),true)
 assert.equal(stop.recordObservation({ok:true,status:'analyzed'}),false)
 assert.equal(stop.recordVerified(),false)
 const capture={id:'a'.repeat(32),createdAt:now,images:[{file:'storyboard-01.jpg'}]}
 assert.equal(stop.recordCaptures([capture]),true)
 const row=live.snapshot(scope).recent[0]
 assert.deepEqual(row.visualOutcome,{status:'failed',stage:'sampling',code:'video_range_identity_mismatch'})
 assert.equal(row.visualGalleryId,undefined);assert.doesNotMatch(JSON.stringify(row),/private path/)
 assert.equal(live.allowsCapture(scope,capture.id,'storyboard-01.jpg'),true)
 assert.equal(live.allowsCapture('other',capture.id,'storyboard-01.jpg'),false)
 assert.equal(live.allowsCapture(scope,capture.id,'storyboard-02.jpg'),false)
 now+=30*60_000;assert.equal(live.allowsCapture(scope,capture.id,'storyboard-01.jpg'),false)
 assert.equal(live.snapshot(scope).recent[0].visualCaptures,undefined)
})

test('returned analysis cannot become verified until original host proof settles',()=>{
 const live=createLiveLifeActivity(),scope='0123456789abcdef'
 const stop=live.start('video-observe',scope,{bvid:'BV1234567890'});stop()
 stop.recordObservation({ok:true,status:'analyzed',description:'private model text'})
 assert.equal(live.snapshot(scope).recent[0].visualOutcome.code,'awaiting-evidence')
 assert.equal(stop.recordVerified(),true)
 assert.equal(live.snapshot(scope).recent[0].visualOutcome.code,'visual-evidence-verified')
 assert.doesNotMatch(JSON.stringify(live.snapshot(scope)),/private model text/)
})


test('rejected visual evidence is settled and cannot be promoted later',()=>{
 const live=createLiveLifeActivity(),scope='0123456789abcdef'
 const stop=live.start('video-observe',scope,{bvid:'BV1234567890'});stop()
 stop.recordObservation({ok:true,status:'analyzed'})
 assert.equal(stop.recordUnverified(),true);assert.equal(stop.recordVerified(),false)
 assert.equal(live.snapshot(scope).recent[0].visualOutcome.code,'visual-evidence-unverified')
})


test('IP rejection guidance follows the actual sampling receipt, never a successful or other failed observation',async()=>{
 const {readFileSync}=await import('node:fs'),{runInNewContext}=await import('node:vm')
 const ui=readFileSync(new URL('../lib/management-console.js',import.meta.url),'utf8').replace(/\r\n/g,'\n')
 const start=ui.indexOf('  const visualExecutionText=row=>{'),end=ui.indexOf('  const renderVisualAttemptHistory=',start)
 assert.ok(start>=0&&end>start)
 const hints=ui.slice(ui.indexOf('  const dshHints={'),ui.indexOf('  // Gallery evidence is read-only'))
 const render=runInNewContext(hints+ui.slice(start,end)+'\nvisualExecutionText')
 assert.match(render({visualOutcome:{status:'failed',stage:'image-handoff',code:'vision-dsh-attachment'}}),/DSH 图片附件准备或读取失败/)
 const scope='0123456789abcdef',live=createLiveLifeActivity()
 const stop=live.start('video-observe',scope,{bvid:'BV1234567890'});stop()
 stop.recordObservation({ok:false,status:'video_source_ip_rejected',error:'private path or secret'})
 const row=live.snapshot(scope).recent[0],text=render(row)
 assert.deepEqual(row.visualOutcome,{status:'failed',stage:'sampling',code:'video_source_ip_rejected'})
 assert.match(text,/视频源网络地址校验未通过.*video_source_ip_rejected.*公网 IP.*Clash.*TUN.*Fake-IP.*已有核验画面不受影响/)
 assert.doesNotMatch(text,/private path or secret/)
 assert.equal(render({visualOutcome:{status:'failed',stage:'sampling',code:'preview_http_error'}}),'观察未完成 · 画面采样 · preview_http_error')
 assert.equal(render({visualOutcome:{status:'cached',stage:'evidence',code:'visual-evidence-verified'}}),'已核验既有观察（缓存）')
 assert.equal(render({visualOutcome:{status:'analyzed',stage:'evidence',code:'visual-evidence-verified'}}),'本次视觉证据已核验')
 assert.equal(render({}),'观察阶段已结束 · 结果未记录')
})

test('activity summary retains prior decisions without leaking gallery data, expired phases or other accounts',()=>{
 let now=1_800_000_000_000
 const live=createLiveLifeActivity({now:()=>now}),scope='0123456789abcdef'
 const bvid='BV1234567890'
 for(const read of [true,false]){
   const stop=live.start('video-observe',scope,{maxAgeMs:1000,bvid})
   now+=1001
   if(read)live.snapshot(scope)
   stop()
   assert.equal(stop.recordGallery({ok:true,id:'c'.repeat(32)}),false)
 }
 assert.deepEqual(live.snapshot(scope).summary,[])
 live.start('dm','other')()
 live.start('life',scope)()
 for(let i=0;i<12;i++){
   const done=live.start('video-observe',scope,{bvid})
   done()
   assert.ok(done.recordGallery({ok:true,id:'a'.repeat(32)}))
 }
 const {summary,recent}=live.snapshot(scope)
 assert.equal(recent.length,8)
 assert.equal(summary.length,13)
 assert.equal(summary[0].kind,'life')
 assert.ok(summary.every(x=>!x.bvid&&!x.visualGalleryId&&!x.visualCaptures&&!x.scope))
 assert.deepEqual(live.snapshot('').summary,[])
 now+=48*3600_000
 assert.deepEqual(live.snapshot(scope).summary,[])
})
