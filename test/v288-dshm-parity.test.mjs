import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {once} from 'node:events'
import {Readable} from 'node:stream'
import jpeg from 'jpeg-js'
import {hostFetch,streamFetch,createServer} from '../lib/host-network.mjs'
import {createMobileReads,mobileTools} from '../lib/dshm-bili-read.mjs'
import {parseBiliJson} from '../lib/dshm-https.mjs'
import {normalizeReplyNotifications,normalizeAtNotifications} from '../lib/comment-inbox.mjs'
import {markMobileWatch,mobileWatchSnapshot} from '../lib/dshm-video-ledger.mjs'
import {readOwnedVideoLedger} from '../lib/video-owned-ledger.mjs'
import {samplePreview,observePreview} from '../lib/mobile-preview.mjs'
import {buildVideoEvidenceBundle} from '../lib/video-evidence-bundle.mjs'
import {buildVideoPerceptionTimeline} from '../lib/video-perception-timeline.mjs'
import {buildVideoPerceptionHandoff} from '../lib/video-perception-handoff.mjs'
import {verifyEpisodeVideoVisual} from '../lib/life-episode-video-visual.mjs'
import {listLifeVideoGallery,readLifeVideoGalleryImage,settleVerifiedVideoReplay} from '../lib/life-video-gallery.mjs'
import {cropStudyImage} from '../lib/study-image-crop.mjs'
import {McpClient} from '../lib/mcp.mjs'
const bvid='BV1ab411c7mD',uid='12345',info={bvid,title:'双色',aid:24,cid:123,duration:50}
function fixture(t){
  const home=mkdtempSync(join(tmpdir(),'phone-life-'))
  t.after(()=>rmSync(home,{recursive:true,force:true}))
  return home
}

test('loopback reads, streaming POST, redirect policy and cancellation',async t=>{
  let calls=0
  const server=createServer(async(req,res)=>{
    calls++
    if(req.url==='/redirect'){res.writeHead(302,{location:'/target'});res.end();return}
    if(req.url==='/hang'){res.writeHead(200);res.write('partial');return}
    let body=''
    for await(const chunk of req)body+=chunk
    res.end(JSON.stringify({body}))
  })
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>{server.closeAllConnections();server.close()})
  const base='http://127.0.0.1:'+server.address().port
  assert.deepEqual(await (await hostFetch(base,{method:'POST',body:'你好'})).json(),{body:'你好'})
  assert.equal(calls,1)
  await assert.rejects(streamFetch(base+'/redirect',{redirect:'error'}))
  assert.equal((await streamFetch(base+'/redirect',{redirect:'manual'})).status,302)
  assert.equal(calls,3)
  assert.equal((await streamFetch(base+'/redirect')).redirected,true)
  const ctl=new AbortController()
  const row=await streamFetch(base+'/hang',{signal:ctl.signal})
  ctl.abort()
  await assert.rejects(row.text())
})

test('MCP follows a paginated catalog and rejects repeated cursors',async()=>{
  for(const broken of [true,false]){
    const client=new McpClient({command:process.execPath,args:['-e',`
      require('node:readline').createInterface({input:process.stdin}).on('line',line=>{
        const {id,method,params}=JSON.parse(line)
        if(id)console.log(JSON.stringify({jsonrpc:'2.0',id,result:method==='initialize'?{}:
         {tools:[{name:params.cursor?'b':'a'}],nextCursor:params.cursor&&!${broken}?null:'page2'}}))
      })`]})
    try{
      if(broken)await assert.rejects(client.listToolNames(),/分页/)
      else assert.deepEqual(await client.listToolNames(),['a','b'])
    }finally{await client.stopAndWait()}
  }
})

function phone(respond){
  const requests=[],charges=[]
  const client=createMobileReads({binding:{mobileReadScope:()=>({check(){},uid,cookie:'fixture'})},
    active:()=>true,acquire:name=>charges.push(name),get:async(url,opts)=>{
      const u=new URL(url)
      requests.push([u.pathname,opts.headers.Cookie])
      if(opts.binary)return respond(u)
      return {json:async()=>({code:0,data:u.pathname.endsWith('/nav')?{mid:uid,isLogin:true,wbi_img:{img_url:'a'.repeat(32),sub_url:'b'.repeat(32)}}:respond(u)})}
    }})
  return {client,requests,charges}
}
test('account notice identities survive JSON and the production inbox normalizers',async()=>{
  const row=parseBiliJson('{"id":912345678912345678,"user":{"mid":40001},"item":{"business":"评论","subject_id":12345,"source_id":912345678912345679,"source_content":"你好","uri":"https://www.bilibili.com/video/BV1ab411c7mD","at_details":[{"mid":12345}]}}')
  assert.equal(row.item.source_id,'912345678912345679')
  const {client,requests,charges}=phone(u=>u.pathname.endsWith('unread')?{reply:2,at:1,unknown:'redact'}:{items:[row]})
  assert.equal(mobileTools.length,25)
  assert.deepEqual(await client.call('bili_unread_messages'),{reply:2,at:1})
  const replies=await client.call('bili_received_replies')
  assert.equal(normalizeReplyNotifications(replies,uid)[0].rpid,row.item.source_id)
  const at=await client.call('bili_received_at_and_likes')
  assert.equal(normalizeAtNotifications(at,uid)[0].rpid,row.item.source_id)
  assert.equal(charges.length,4)
  assert.equal(requests.length,7)
  assert.ok(requests.every(x=>x[1]==='fixture'))
  await assert.rejects(client.call('bili_unread_messages',{}, {isCurrent:()=>false}))
  assert.equal(requests.length,7)
})
test('public author feed never receives a cookie, detail filters CDN, rejects mismatches',async()=>{
  const item={id_str:'123456789',modules:{module_author:{mid:23456},module_dynamic:{desc:{text:'图文'},major:{draw:{items:[
    {src:'https://i1.hdslb.com/bfs/draw/a.jpg?token=test'},{src:'https://bad.invalid/x'}]}}}}}
  const {client,requests}=phone(()=>({items:[item],item}))
  assert.equal((await client.call('bili_user_dynamics',{uid:23456})).dynamics[0].text,'图文')
  assert.equal(requests[0][1],undefined)
  await assert.rejects(client.call('bili_user_dynamics',{uid:23455}))
  await assert.rejects(client.call('bili_dynamic_info',{dynamic_id:'123456788'}))
  assert.deepEqual((await client.call('bili_dynamic_info',{dynamic_id:'123456789'})).imageUrls,['https://i1.hdslb.com/bfs/draw/a.jpg'])
})
test('folder ownership and media identity checked, protobuf timing is in seconds',async()=>{
  const {client}=phone(u=>u.pathname.endsWith('list-all')?{list:[{id:77,mid:uid,title:'收藏'}]}:
    u.pathname.endsWith('resource/list')?{info:{id:77},medias:[{bvid}]}:
    u.pathname.endsWith('seg.so')?Buffer.from([10,7,16,232,7,58,2,104,105]):info)
  assert.equal((await client.call('bili_favorite_lists')).lists[0].id,77)
  await assert.rejects(client.call('bili_favorite_lists',{uid:88}))
  assert.equal((await client.call('bili_favorite_content',{media_id:77})).medias[0].bvid,bvid)
  await assert.rejects(client.call('bili_favorite_content',{media_id:78}))
  assert.deepEqual((await client.call('bili_danmaku',{bvid})).danmakus,[{text:'hi',time:1}])
})
test('mobile watch and selection share one desktop ledger, idempotent and rollback safe',t=>{
  const home=fixture(t),opts={uid,home,includeOwnerWatches:true},mark=(tool,args,check=()=>{})=>markMobileWatch({...opts,tool,args:{bvid,title:'画面',...args},check})
  assert.equal(mobileWatchSnapshot(opts).ok,false)
  const owner={observation_id:'a'.repeat(32),expected_account:uid,visual_gallery_id:'b'.repeat(32)}
  mark('bili_ledger_mark',{status:'主 Session 指定观看'})
  mark('bili_session_watch_mark',owner)
  assert.equal(mobileWatchSnapshot(opts).rows[0].picked,false)
  assert.throws(()=>mark('bili_session_watch_mark',{...owner,expected_account:'1234'}))
  assert.throws(()=>mark('bili_session_watch_mark',{...owner,observation_kind:'focus'}))
  let n=0
  assert.throws(()=>mark('bili_ledger_mark',{status:'挑中'},()=>{if(++n===2)throw Error('revoked')}))
  assert.equal(mobileWatchSnapshot(opts).rows[0].picked,false)
  for(const first of [true,false])assert.equal(mark('bili_ledger_mark',{status:'挑中'}).recorded_selection,first)
  const snap=mobileWatchSnapshot(opts)
  assert.equal(snap.rows[0].reviewState,'pending')
  assert.deepEqual(mobileWatchSnapshot({...opts,uid:'34567'}).rows,[])
  assert.deepEqual(snap,readOwnedVideoLedger({...opts,python:process.env.PYTHON||(process.platform==='win32'?'python':'python3')}))
})

function preview(overrides={}){
  const rgba=Buffer.alloc(96*32*4,255)
  for(let i=0;i<96*32;i++){rgba[i*4]=i%96<48?240:10;rgba[i*4+1]=10;rgba[i*4+2]=i%96<48?10:240}
  const image=jpeg.encode({data:rgba,width:96,height:32},95).data
  const data={img_x_len:2,img_y_len:1,img_x_size:48,img_y_size:32,image:['//i0.hdslb.com/bfs/videoshot/a.jpg'],cid:123,index:[0,1,12],...overrides}
  const args={bvid,capture_for_gallery:true}
  const options={args,frames:12,tiles:4,current:()=>true,guard:fn=>fn(),request:async(url,opts)=>{
    assert.equal(opts.redirect,'error');assert.equal(opts.credentials,'omit')
    const raw=url.endsWith('.jpg')?image:url.endsWith('.bin')?Buffer.from([0,0,0,1,0,12]):
      Buffer.from(JSON.stringify({code:0,data:url.includes('web-interface')?info:data}))
    return {status:200,redirected:false,body:Readable.from([raw])}
  }}
  return options
}
test('real JPEG sample to timed evidence, gallery, scoped replay and blue-cell crop',async t=>{
  const home=fixture(t),opts=preview(),sample=await samplePreview(opts)
  const visual=await observePreview({...opts,sample,home,invoke:async({images})=>{
    assert.equal(jpeg.decode(Buffer.from(images[0].data,'base64')).width,96)
    return 'R1C1 [00:01] 左边是红色。\nR1C2 [00:12] 右边是蓝色。'
  }})
  const evidence=buildVideoEvidenceBundle({bvid,info,visual})
  assert.equal(evidence.verifiedContent,true)
  assert.equal(evidence.observedVideoPlayback,false)
  const timeline=buildVideoPerceptionTimeline({bvid,evidence,visual})
  const perceptionHandoff=buildVideoPerceptionHandoff({bvid,depth:'standard',info,visual,evidence,timeline})
  const proof=verifyEpisodeVideoVisual({bvid,depth:'standard',result:{bvid,ok:true,viewDepth:'standard',info,visual,videoEvidence:evidence,perceptionHandoff}})
  assert.equal(proof?.frameCount,2)
  const account='1'.repeat(16)
  const saved=settleVerifiedVideoReplay(home,{account,bvid,proof,visual,captures:[visual.debugCapture],isCurrent:()=>true})
  assert.equal(saved.ok,true)
  const file=listLifeVideoGallery(home,account)[0].images[0].file
  const board=readLifeVideoGalleryImage(home,account,saved.id,file)
  assert.equal(readLifeVideoGalleryImage(home,'2'.repeat(16),saved.id,file),null)
  const bytes=await cropStudyImage(board,{grid:[2,1],cell:2,box:[0,0,1000,1000]},{allowNode:true})
  const blue=jpeg.decode(bytes)
  assert.equal(blue.width,48)
  assert.ok(blue.data[2]>190&&blue.data[0]<60)
  await assert.rejects(observePreview({...opts,sample,home,invoke:async()=>'R1C1 [00:09] 错时'}))
  await assert.rejects(observePreview({...opts,sample,home,current:()=>false,invoke:()=>assert.fail()}))
})
test('binary time index and focus work, malformed identities, times, geometry and destinations fail closed',async()=>{
  const opts=preview({index:[],pvdata:'//boss.hdslb.com/videoshotpvhdboss/a.bin'})
  assert.deepEqual((await samplePreview({...opts,args:{bvid,focus_start_seconds:8,focus_end_seconds:16}})).times,[12])
  for(const bad of [{cid:345},{index:[0,10,9]},{index:[0,1,55]},{img_x_size:80},{image:['https://i0.hdslb.com/bfs/avatar/a.jpg']},{image:['https://elsewhere.invalid/bfs/videoshot/a.jpg']}]){
    await assert.rejects(samplePreview(preview(bad)))
  }
  await assert.rejects(samplePreview({...opts,args:{bvid,network_budget_bytes:1}}))
})

test('dynamic thread verifies the typed area and direct parent, refuses other authors and OIDs',async()=>{
  const item={id_str:'3456789',type:'DYNAMIC_TYPE_DRAW',basic:{comment_id_str:'222',comment_type:11},
    modules:{module_author:{mid:'45678'},module_dynamic:{}}}
  const root={rpid_str:'123',member:{mid:uid},oid:'222',type:11}
  const reply={...root,rpid_str:'124',root:'123',parent:'123',member:{mid:56789}}
  const {client}=phone(u=>u.pathname.endsWith('/detail')?{item}:{root,replies:[reply]})
  const run=()=>client.call('bili_dynamic_comment_context',{dynamic_id:'3456789',target_rpid:'124',root:'123'})
  assert.equal((await run()).replyToUid,uid)
  reply.parent='999'
  assert.equal((await run()).replyToUid,'')
  reply.oid='223'
  await assert.rejects(run())
  item.basic.comment_type=17
  await assert.rejects(run())
})
test('rank uses the fixed signed partition and never confirms an unsupported period',async()=>{
  let last
  const {client}=phone(u=>{last=u;return {list:[info]}})
  const get=async(category,day)=>client.call('bili_rank',{category,day})
  const row=await get('music',7)
  assert.equal(last.searchParams.get('rid'),'1003')
  assert.equal(row.dayVerified,false)
  assert.equal(row.videos[0].bvid,bvid)
  await assert.rejects(get('constructor',7))
})

test('multiple host boards use one invocation and cannot trade places',async()=>{
  const opts=preview(),one=(await samplePreview(opts)).boards[0]
  const sample={boards:[one,{...one,times:[26,35]}],times:[1,12,26,35],sampling:{storyboard_count:2}}
  const lines='BOARD 1\nR1C1 [00:01] 红。\nR1C2 [00:12] 蓝。\nBOARD 2\nR1C1 [00:26] 红。\nR1C2 [00:35] 蓝。'
  let calls=0
  const run=answer=>observePreview({...opts,args:{bvid},sample,singleRequest:true,invoke:async({images})=>{
    calls++;assert.equal(images.length,2);return answer
  }})
  assert.equal((await run(lines)).visionBoardReceipts.length,2)
  assert.equal(calls,1)
  await assert.rejects(run(lines.replace('BOARD 1','BOARD 2')))
})

test('idle stdio loss invalidates the original worker, never repeats a call',{timeout:5000},async()=>{
  let done
  const closed=new Promise(resolve=>{done=resolve})
  const client=new McpClient({onDisconnect:done,command:process.execPath,args:['-e',`
    require('node:readline').createInterface({input:process.stdin}).on('line',line=>{
      const req=JSON.parse(line)
      if(req.id)console.log(JSON.stringify({id:req.id,jsonrpc:'2.0',result:{}}))
      if(req.method==='notifications/initialized')process.exit(0)
    })`]})
  try{await client.start();assert.equal(await closed,client);assert.equal(client.running,false)}
  finally{await client.stopAndWait()}
})

test('streaming transport preserves header lookup, empty and single-consumer bodies without Undici',async t=>{
  const server=createServer((req,res)=>{
    if(req.url==='/empty'){res.writeHead(204);res.end();return}
    res.setHeader('X-Fixture',req.headers['x-fixture']||'unknown')
    res.end(Buffer.from([9,8,7]))
  })
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>{server.closeAllConnections();server.close()})
  const url='http://127.0.0.1:'+server.address().port
  const binary=await streamFetch(url,{headers:{'X-Fixture':'exact'}})
  assert.equal(binary.headers.get('x-FIXTURE'),'exact')
  assert.equal(binary.headers.get('missing'),null)
  assert.deepEqual([...new Uint8Array(await binary.arrayBuffer())],[9,8,7])
  await assert.rejects(binary.text())
  const empty=await streamFetch(url+'/empty')
  assert.equal(empty.body,null)
  assert.equal(await empty.text(),'')
  await assert.rejects(streamFetch(url,{headers:{'bad name':'invalid'}}))
})

test('mobile study part reads pin the SDK page and exact focus before replay, without first-page authority',async t=>{
 const {verifyStudyPreview}=await import('../lib/life-episode-video-visual.mjs')
 const home=fixture(t),opts=preview({cid:456}),paths=[]
 const page={page:2,cid:456,duration:20},pages=[{page:1,cid:123,duration:30},page]
 let currentPages=pages
 const request=async(url,o)=>{
   paths.push(url)
   if(url.includes('web-interface'))return {status:200,body:Readable.from([Buffer.from(JSON.stringify({code:0,data:{...info,pages:currentPages}}))])}
   return opts.request(url,o)
 }
 const args={...opts.args,part:2,expected_cid:'456',perception_source:'preview',focus_start_seconds:8,focus_end_seconds:16}
 const read=(change={})=>samplePreview({...opts,request,args:{...args,...change}})
 const sample=await read()
 assert.match(paths[1],/cid=456&/)
 assert.deepEqual(sample.times,[12])
 const visual=await observePreview({...opts,args,sample,home,invoke:async()=>'R1C1 [00:12] 看见蓝色方块。'})
 const selection={part:2,cid:'456',focus:sample.focus},capture=visual.debugCapture
 const validate=(v=visual,s=selection,c=capture)=>verifyStudyPreview({bvid,selection:s,visual:v,capture:c})
 const proof=validate()
 assert.equal(proof?.cid,'456');assert.equal(proof.firstAtMs,12000)
 const account='7'.repeat(16)
 const saved=settleVerifiedVideoReplay(home,{account,bvid,proof,visual,captures:[capture],phase:'focus',isCurrent:()=>true})
 assert.ok(saved.ok)
 assert.equal(listLifeVideoGallery(home,account)[0].cid,'456')
 assert.equal(listLifeVideoGallery(home,account)[0].part,2)
 const {offerBoards}=await import('../lib/life-study-studio.mjs')
 const boards=offerBoards(home,account,Date.now)
 assert.equal(boards.load(boards.recent[0],'encounter').meta.part,2)
 // Execute the production adapter, including the common per-video lease,
 // current account gate and actual gallery write. The only read is vision.
 const {readFileSync}=await import('node:fs')
 const {runInNewContext}=await import('node:vm')
 const {withLifeVideoVisualLease}=await import('../lib/life-planner-atomic.mjs')
 const src=readFileSync(new URL('../index.js',import.meta.url),'utf8')
 const body=src.slice(src.indexOf('    watch:async(bvid,live,selection)=>')+10,src.indexOf('    vision:async input=>'))
 const safe=src.slice(src.indexOf('  const safeVideoDebugCapture='),src.indexOf('    return {id:value.id,kind:value.kind,createdAt:'))
 assert.ok(safe.includes('const safeVideoDebugCapture='))
 const end=src.indexOf('\n  }',src.indexOf('    return {id:value.id,kind:value.kind,createdAt:'))+4
 const captures=src.slice(src.indexOf('  const safeVideoDebugCapture='),end)
 let reads=0,ended=0,live=true
 const watch=runInNewContext(captures+'\n({watch:'+body+'}).watch',{
   withLifeVideoVisualLease,stateDir:home,verifyStudyPreview,settleVerifiedVideoReplay,videoDebugExpiry:1800000,
   trustedLifeAccountTag:()=>account,videoVisionState:{epoch:1},videoVisionCurrent:e=>e===1,
   studyVisualCurrent:fn=>fn(),lifeResourceScheduler:{run:(_,fn)=>fn(()=>{})},
   readActionContext:{run:(_,fn)=>fn()},liveLifeActivity:{start:()=>()=>{ended++}},
   parseMaybeJson:value=>value,randomUUID:()=>account+account,call:async(name,payload,options)=>{
     reads++
     assert.equal(name,'bili_preview_vision');assert.equal(options.isCurrent(),true)
     assert.equal(payload.expected_cid,'456');assert.equal(payload.part,2)
     assert.equal(payload.focus_start_seconds,8);assert.equal(payload.focus_end_seconds,16)
     assert.equal(payload.perception_source,'preview');assert.equal(payload.capture_for_gallery,true)
     if(reads===2)live=false
     return visual
   }
 })
 const id=await watch(bvid,()=>live,selection)
 assert.ok(id&&id!==saved.id)
 assert.equal(listLifeVideoGallery(home,account).find(row=>row.id===id).part,2)
 assert.equal(await watch(bvid,()=>live,selection),'')
 assert.equal(reads,2);assert.equal(ended,2)
 assert.equal(listLifeVideoGallery(home,account).length,2)
 for(const invalid of [{...selection,cid:'123'},{...selection,part:1},{...selection,focus:null},
    {...selection,focus:{startSeconds:13,endSeconds:17}}])assert.equal(validate(visual,invalid),null)
 assert.equal(validate({...visual,status:'cached'}),null)
 assert.equal(validate(visual,selection,{images:[{times:[1]}]}),null)
 assert.equal(validate({...visual,sampling:{...sample.sampling,part_duration:10}}),null)
 assert.equal(validate({...visual,visionBoardReceipts:[]}),null)
 paths.length=0
 for(const invalid of [{part:0},{part:3},{expected_cid:'123'},{capture_for_gallery:false},{perception_source:'adaptive'}])
   await assert.rejects(read(invalid))
 for(const rows of [[...pages,page],[...pages,{page:3,cid:456,duration:25}],[pages[0],{...page,cid:999}]]){
   currentPages=rows
   await assert.rejects(read())
 }
 assert.ok(paths.every(url=>url.includes('web-interface')))
})
