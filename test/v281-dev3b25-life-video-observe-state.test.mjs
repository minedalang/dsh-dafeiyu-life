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
