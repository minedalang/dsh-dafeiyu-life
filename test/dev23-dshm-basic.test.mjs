import jpeg from 'jpeg-js'
import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,readFileSync,writeFileSync,rmSync,existsSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {Readable} from 'node:stream'
import {EventEmitter} from 'node:events'
import {syncBuiltinESMExports} from 'node:module'
import {inflateSync} from 'node:zlib'
import https from 'node:https'
import {apply} from '../index.js'
import {createAccountBinding} from '../lib/account-binding.mjs'
import {createMobileReads,mobileRuntimeReady} from '../lib/dshm-bili-read.mjs'
import {mobileGet} from '../lib/dshm-https.mjs'
import {mobileQrPng} from '../lib/dshm-qr.mjs'
import {prepareDshmMainPython} from '../lib/dshm-runtime.mjs'

const bv='BV1ab411c7mD',uid='10001',login={dedeuserid:uid,sessdata:'offline-session',bili_jct:'offline-jct',buvid3:'offline-buvid'}
const challenge='https://passport.bilibili.com/h5-app/passport/login/scan?navhide=1&qrcode_key=FIXTURE_ONLY'
const nav={isLogin:true,mid:10001,uname:'测试鱼',wbi_img:{img_url:'https://example.invalid/'+'a'.repeat(32)+'.png',sub_url:'https://example.invalid/'+'b'.repeat(32)+'.png'}}
const view={aid:12345,bvid:bv,cid:56789,title:'测试标题',desc:'说明',duration:80,stat:{view:22},owner:{name:'测试',mid:123}}
const candidate={...view,author:'测试',title:'<em class="keyword">测试</em>标题'}
const fixture=t=>{
 const dir=mkdtempSync(join(tmpdir(),'fish-phone-'))
 t.after(()=>rmSync(dir,{recursive:true,force:true}))
 return dir
}
function network(t,respond){
 const old=https.get
 t.after(()=>{https.get=old;syncBuiltinESMExports()})
 https.get=(url,options,callback)=>{
   const req=new EventEmitter()
   const {body,status=200,complete=true,cookies=[],raw}=respond(new URL(url),options)
   const res=Readable.from([Buffer.from(raw??JSON.stringify(body))])
   Object.assign(res,{statusCode:status,complete,headers:{'set-cookie':cookies}})
   queueMicrotask(()=>callback(res))
   return req
 }
 syncBuiltinESMExports()
}
test('DSHM: QR PNG self check, no silent truncation and independent image bytes',()=>{
 assert.equal(mobileRuntimeReady(),true)
 const png=mobileQrPng(challenge)
 assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a')
 const n=png.readUInt32BE(16)
 assert.equal(png.readUInt32BE(20),n)
 const raw=inflateSync(png.subarray(41,41+png.readUInt32BE(33)))
 assert.equal(raw.length,(n+1)*n)
 for(let i=0;i<24;i++)assert.ok(raw.subarray(i*(n+1)+1,(i+1)*(n+1)).every(b=>b===255))
 assert.notDeepEqual(png,mobileQrPng(challenge+'2'))
 assert.throws(()=>mobileQrPng('a'.repeat(2332)))
})
test('DSHM: command diagnosis keeps errno and sandbox layout, never an absolute path',async()=>{
 let log=''
 const result=await prepareDshmMainPython({cwd:'/app',env:{DSHM_SANDBOX_HOME:'/private/home',PATH:'/private/other'},
   venvRoot:'/private/venv',probe:path=>({ok:false,reason:'python-process-start-failed',startCode:path.endsWith('3.12')?'EACCES':'EPERM'}),
   exists:()=>false,stage(){},log:x=>log+=x,spawn:()=>assert.fail()})
 assert.equal(result.ok,false)
 assert.match(log,/toolchain\/python\/bin\/python3.12=EACCES/)
 assert.match(log,/bin\/python3=EPERM/)
 assert.doesNotMatch(log,/private/)
})
test('DSHM: HTTPS rejects cross-host, oversized, redirected, incomplete and malformed responses',async t=>{
 const rows=[{status:302,body:{}},{raw:'a'.repeat(1048577)},{complete:false,body:{}},{raw:'{secret'}]
 network(t,()=>rows.shift())
 for(const url of ['https://api.bilibili.com.evil.invalid','https://api.bilibili.com:9999','http://api.bilibili.com','https://a@api.bilibili.com','https://aisubtitle.hdslb.com/a'])
   await assert.rejects(mobileGet(url,{headers:{Cookie:'secret'}}),/无效/)
 for(let i=0;i<4;i++)await assert.rejects(mobileGet('https://api.bilibili.com/'),/响应异常/)
 assert.equal(rows.length,0)
})
function backend(t,reply){
 const dir=fixture(t),file=join(dir,'bili_credential.json')
 writeFileSync(file,JSON.stringify(login))
 const binding=createAccountBinding({dataDir:dir}),seen=[],budget=[]
 const client=createMobileReads({binding,active:()=>true,acquire:k=>budget.push(k),get:async(url,options)=>{
   const u=new URL(url)
   seen.push({u,options})
   const body=await reply(u,options)
   return {json:async()=>body}
 }})
 t.after(()=>client.shutdown())
 return {client,seen,budget,file,binding}
}
test('DSHM: bounded search, feed, BV, AID, comments and timed official captions',async t=>{
 const {client,seen,budget}=backend(t,u=>{
   const paths={
     '/x/web-interface/nav':nav,
     '/x/web-interface/wbi/search/type':{result:[candidate,candidate,{bvid:'bad'}]},
     '/x/web-interface/wbi/index/top/feed/rcmd':{item:[candidate,{...candidate,bvid:'BV1234567890',is_ad:true}]},
     '/x/web-interface/view':view,
     '/x/v2/reply':{replies:[{member:{mid:'9',uname:'甲'},content:{message:'公开内容'},rpid:23}]},
     '/x/player/v2':{cid:56789,subtitle:{subtitles:[{lan:'ai-zh',subtitle_url:'//aisubtitle.hdslb.com/fixture'}]}}
   }
   if(u.pathname==='/fixture')return {body:Array.from({length:200},(_,i)=>({content:'第'+i+'句',from:i,to:i+1}))}
   return {code:0,data:paths[u.pathname]}
 })
 assert.equal((await client.call('bili_check_credential')).uid,uid)
 const hits=await client.call('bili_search',{keyword:'小 鱼&foo=1'})
 assert.equal(hits.count,1);assert.equal(hits.videos[0].title,'测试标题')
 assert.equal(seen[2].u.searchParams.get('keyword'),'小 鱼&foo=1')
 assert.equal(seen[2].u.searchParams.has('foo'),false)
 assert.match(seen[2].u.searchParams.get('w_rid'),/^[a-f0-9]{32}$/)
 assert.equal((await client.call('bili_home_recommendations')).count,1)
 assert.equal((await client.call('bili_video_info',{bvid:bv})).author_uid,'123')
 assert.equal((await client.call('bili_video_info_by_aid',{aid:12345})).bvid,bv)
 assert.equal((await client.call('bili_comments',{bvid:bv})).comments[0].content,'公开内容')
 const sub=await client.call('bili_subtitle',{bvid:bv})
 assert.equal(sub.timed_segments.length,160);assert.equal(sub.timed_segments.at(-1).startSeconds,199)
 assert.equal(sub.can_claim_full_video_watched,false)
 assert.equal(seen.at(-1).options.headers.Cookie,undefined)
 assert.ok(seen.slice(0,-1).every(x=>x.u.hostname==='api.bilibili.com'&&x.options.headers.Cookie.includes(login.sessdata)))
 assert.equal(budget.length,5)
})
test('DSHM: refusal before network, wrong identities, auth change and abort discard the result',async t=>{
 let reply=()=>({code:0,data:view})
 const {client,seen,file}=backend(t,()=>reply())
 for(const name of ['bili_send_message','bili_video_like','bili_send_message_manual','bili_reply','unknown'])
   await assert.rejects(client.call(name),/未提交/)
 const read=opts=>client.call('bili_video_info',{bvid:bv},opts)
 await assert.rejects(read({beforeRequest:()=>false}))
 await assert.rejects(read({isCurrent:()=>false}))
 await assert.rejects(read({signal:AbortSignal.abort()}))
 assert.equal(seen.length,0)
 await assert.rejects(client.call('bili_video_info_by_aid',{aid:'111'}),/不一致/)
 await assert.rejects(client.call('bili_video_info',{bvid:'BV1234567890'}),/不一致/)
 reply=()=>({code:-101,message:'secret'})
 assert.deepEqual(await read(),{ok:false,code:-101,error:'B站登录已失效'})
 reply=()=>({code:-412,message:'secret'})
 await assert.rejects(read(),/^Error: B站读取失败 code=-412$/)
 reply=()=>({code:0,data:{...nav,mid:99}})
 await assert.rejects(client.call('bili_home_recommendations'),/身份不一致/)
 reply=()=>{writeFileSync(file,JSON.stringify({...login,sessdata:'changed'}));return {code:0,data:view}}
 await assert.rejects(read(),/身份变化/)
 await client.shutdown()
 await assert.rejects(read(),/失效/)
})
test('DSHM: a caption URL cannot receive account credentials or redirect to an arbitrary host',async t=>{
 for(const url of ['https://localhost/foo','https://aisubtitle.hdslb.com.bad.invalid/foo','http://aisubtitle.hdslb.com/a']){
   const {client,seen}=backend(t,u=>({code:0,data:u.pathname.endsWith('view')?view:{subtitle:{subtitles:[{subtitle_url:url}]}}}))
   await assert.rejects(client.call('bili_subtitle',{bvid:bv}),/响应异常/)
   assert.equal(seen.length,2)
 }
})

test('DSHM production routes: no child Python, staged login, restart, review, host proof, lexical finish and budgeted check', {timeout:45000},async t=>{
 const home=fixture(t),dir=join(home,'bili-duty'),old=Object.getOwnPropertyDescriptor(process,'platform')
 const fetch=globalThis.fetch,env=process.env.PATH
 const overrides=['DSHM_SANDBOX_HOME','DSHM_RUNTIME_ROOT','DSHM_PYTHON','PYTHONHOME','BILI_DUTY_VENV_PYTHON']
 const original=overrides.map(k=>process.env[k])
 t.after(()=>overrides.forEach((k,i)=>{if(original[i]===undefined)delete process.env[k];else process.env[k]=original[i]}))
 for(const key of overrides)delete process.env[key]
 const box=join(home,'signed')
 process.env.DSHM_SANDBOX_HOME=box
 mkdirSync(join(box,'toolchain','python','bin'),{recursive:true})
 writeFileSync(join(box,'toolchain','python','bin','python3.12'),'not executable',{mode:0o600})
 const registered=new Map()
 let visualRequests=0
 let stop=async()=>{},identity=10001,calls=[],probes=0
 t.after(async()=>{try{await stop()}finally{globalThis.fetch=fetch;process.env.PATH=env;Object.defineProperty(process,'platform',old)}})
 Object.defineProperty(process,'platform',{value:'ohos',configurable:true})
 process.env.PATH=''
 globalThis.fetch=async()=>{throw Error('fetch unavailable')}
 network(t,(url,opts)=>{
   calls.push(url.pathname)
   if(url.pathname.endsWith('/generate'))return {body:{code:0,data:{url:challenge,qrcode_key:'offline-key'}}}
   if(url.pathname.endsWith('/poll'))return {body:{code:0,data:{code:0}},cookies:['SESSDATA=offline-session','bili_jct=offline-jct','DedeUserID='+uid,'buvid3=offline-buvid']}
   if(!opts.headers.Cookie?.includes('offline-session'))return {status:401,body:{}}
   if(url.pathname.endsWith('/nav'))return {body:{code:0,data:{...nav,mid:identity}}}
   if(url.pathname.endsWith('/view'))return {body:{code:0,data:view}}
   if(url.pathname.endsWith('/player/v2'))return {body:{code:0,data:{cid:view.cid,subtitle:{subtitles:[]}}}}
   if(url.pathname.endsWith('/unread'))return {body:{code:0,data:{reply:2,at:1}}}
   if(url.pathname.endsWith('/popular'))return {body:{code:0,data:{list:[view]}}}
   if(url.pathname.endsWith('/series/list'))return {body:{code:0,data:{list:[{number:7,name:'第七期'}]}}}
   if(url.pathname.endsWith('/arc/search'))return {body:{code:0,data:{page:{pn:1,count:1},list:{vlist:[{...candidate,mid:123}]}}}}
   if(url.pathname.endsWith('/search/type'))return {body:{code:0,data:{result:[candidate]}}}
   return {status:403,body:{}}
 })
 const boot=()=>{
   let route
   const llm={listProviders:()=>[{id:'fixture'}],listModels:()=>[{id:'local',input:['text','image']}],
     async *stream(req){
       assert.deepEqual(req.tools,[])
       if(JSON.stringify(req).includes('image/jpeg')){
         visualRequests++
         yield {type:'text-delta',text:'R1C1 [00:01] 画面为红色。'}
         yield {type:'finish',reason:{kind:'stop'}}
         return
       }
       probes++;yield {type:'text-delta',text:'DAFEIYU_MODEL_TEST_OK'};yield {type:'finish',reason:{kind:'stop'}}}}
   const disposals=[]
   const ctx={get:k=>k==='llm'?llm:k==='dshHomePath'?(...p)=>join(home,...p):undefined,logger:{info(){},warn(){}},
     tools:{register(spec){registered.set(spec.name,spec)}},webServer:{register(x){if(x.path==='/api/bili-duty')route=x;return{dispose(){}}}},
     effect(f){const x=f();if(typeof x==='function')disposals.push(x);return x},settings:{describe(){return[]}}}
   apply(ctx,{pluginDefaultModelProvider:'fixture',pluginDefaultModelId:'local',masterEnabled:true})
   stop=async()=>{for(const dispose of disposals.splice(0).reverse())await dispose()}
   return async(path,payload,role='owner')=>{
     const req=Readable.from(payload?[Buffer.from(JSON.stringify(payload))]:[])
     Object.assign(req,{method:payload?'POST':'GET',url:'/api/bili-duty/'+path,headers:{host:'127.0.0.1:3080',origin:'http://127.0.0.1:3080','x-dafeiyu-management-intent':'1'},socket:{remoteAddress:'127.0.0.1'}})
     let status,body
     await route.handler(req,{setHeader(){},writeHead(n){status=n},end(s){body=JSON.parse(String(s))}},{principal:{kind:role}})
     return {...body,http:status}
   }
 }
 let request=boot()
 const st=await request('status?view=settings')
 assert.equal(st.dshmMainRuntime,'node-readonly')
 for(const tool of ['bili_user_videos','bili_hot_videos','bili_weekly_hot'])assert.ok(st.dshmReadTools.includes(tool))
 assert.equal(st.venvReady,false);assert.equal(st.biliLoginReady,true)
 assert.notEqual(st.dshmTransport,'verified')
 assert.equal((await request('login/start',{},'device')).http,403)
 assert.equal(calls.length,0)
 // Reproduce the tester's rejected explicit install, then recover without a retry.
 if(old.value==='linux'){
   assert.equal((await request('install',{})).started,true)
   let after
   for(let i=0;i<12;i++){
     after=await request('status?view=settings')
     if(!after.installing)break
     await new Promise(r=>setTimeout(r,50))
   }
   assert.equal(after.installPhase,'failed')
   assert.match(after.installTail,/toolchain\/python\/bin\/python3.12=EACCES/)
   assert.equal(after.biliLoginReady,true)
   assert.equal(after.venvReady,false)
 }
 const qr=await request('login/start',{})
 assert.match(qr.qr,/^data:image\/png;base64,/)
 assert.deepEqual(Buffer.from(qr.qr.split(',')[1],'base64'),mobileQrPng(challenge))
 assert.equal(existsSync(join(dir,'qrcode_login.png')),false)
 const staged=await request('login/poll',{key:qr.key})
 assert.equal(staged.state,'staged')
 assert.doesNotMatch(JSON.stringify(staged),/offline-session|offline-jct/)
 assert.equal(existsSync(join(dir,'bili_credential.json')),false)
 identity=999
 assert.equal((await request('account/pending-identity',{uid})).http,409)
 identity=10001
 assert.equal((await request('account/pending-identity',{uid})).uid,uid)
 assert.equal((await request('account/confirm',{uid})).restartRequired,true)
 assert.notEqual((await request('onboarding/bili/verify',{})).http,200)
 await stop()
 request=boot()
 assert.equal((await request('account/status')).reason,'review-required')
 assert.equal((await request('account/resume',{uid})).http,200)
 const proof=await request('onboarding/bili/verify',{})
 assert.equal(proof.biliVerified,true,proof.error)
 assert.equal(proof.requiredReady,false)
 assert.notEqual((await request('onboarding/complete',{})).http,200)
 const model=await request('headless-model/verify',{provider:'fixture',model:'local',reasoningEffort:''})
 assert.equal(model.ok,true,model.error);assert.equal(probes,1)
 const saved=await request('config',{pluginDefaultModelProvider:'fixture',pluginDefaultModelId:'local',pluginDefaultModelReasoningEffort:''})
 assert.equal(saved.http,200,saved.error)
 const setup=await request('onboarding/complete',{})
 assert.equal(setup.completed,true,setup.error)
 const finish=await request('onboarding/quick/finish',{revision:setup.guideRevision,confirm:'FINISH_GUIDE'})
 assert.equal(finish.runtimeReady,true,finish.error)
 const check=await request('check',{})
 assert.equal(check.ok,true,check.error)
 assert.ok(calls.at(-1).endsWith('/search/type'))
 assert.equal(existsSync(join(dir,'.venv')),false)
 const budget=JSON.parse(readFileSync(join(dir,'accounts',uid,'runtime','bili-read-budget.json')))
 assert.deepEqual(budget.attempts.map(x=>x.kind),['mcp:bili_check_credential','mcp:bili_search','mcp:bili_search'])
 const invoke=(name,args={})=>registered.get(name).execute(args)
 const hot=await invoke('bili_hot_videos')
 assert.equal(hot.videos?.[0]?.bvid,bv,JSON.stringify(hot))
 assert.equal((await invoke('bili_weekly_hot')).list[0].number,7)
 const posts=await invoke('bili_user_videos',{uid:123})
 assert.equal(posts.videos?.[0]?.bvid,bv,JSON.stringify(posts))
 const latest=JSON.parse(readFileSync(join(dir,'accounts',uid,'runtime','bili-read-budget.json')))
 assert.deepEqual(latest.attempts.slice(-4).map(x=>x.kind),['mcp:bili_hot_videos','mcp:bili_weekly_hot','mcp:bili_user_videos','mcp:bili_user_videos'])
 const unread=await invoke('bili_unread_messages');assert.equal(unread.choice,'unavailable');assert.ok(!calls.some(x=>x.endsWith('/unread')))
 const update=await request('config',{visionEnabled:true,visionMode:'independent_dsh',visionModelProvider:'fixture',visionModelId:'local'})
 assert.equal(update.http,200,update.error)
 const image=jpeg.encode({width:48,height:32,data:Buffer.from(Array(48*32).fill([240,10,10,255]).flat())}).data
 // Node 22 jitless cannot construct Undici Response, including in fixtures.
 const response=value=>({status:200,redirected:false,body:Readable.from([Buffer.isBuffer(value)?value:Buffer.from(JSON.stringify(value))])})
 globalThis.fetch=async(url,opts)=>{
   assert.equal(opts.credentials,'omit')
   const path=new URL(url).pathname
   if(path==='/bfs/videoshot/a.jpg')return response(image)
   if(path==='/x/web-interface/view')return response({code:0,data:view})
   assert.equal(path,'/x/player/videoshot')
   return response({code:0,data:{index:[0,1],image:['//i0.hdslb.com/bfs/videoshot/a.jpg'],
     img_x_len:1,img_y_len:1,img_x_size:48,img_y_size:32}})
 }
 const watch=await invoke('bili_watch_video',{bvid:bv,view_depth:'standard',include_comments:false,include_danmaku:false})
 assert.equal(visualRequests,1,JSON.stringify(watch).slice(0,1000))
 assert.match(JSON.stringify(watch),/红色/)
 const script=join(dir,'mcp_server.py'),originalScript=readFileSync(script)
 writeFileSync(script,'# tampered')
 assert.equal((await request('login/start',{})).http,409)
 writeFileSync(script,originalScript)
 assert.equal((await request('status?view=settings')).biliLoginReady,true)
 const log=readFileSync(join(dir,'duty.log'),'utf8')
 assert.doesNotMatch(log,/offline-key|offline-session|offline-jct|FIXTURE_ONLY/)
})

test('DSHM catalogs: owner-bound public submissions, hot pages and selected weeks',async t=>{
 const {client,seen,budget}=backend(t,u=>({code:0,data:({
   '/x/web-interface/nav':nav,
   '/x/space/wbi/arc/search':{page:{pn:2,ps:8,count:10},list:{vlist:[{...candidate,mid:123,play:10,created:9}, {...candidate,mid:123}]}},
   '/x/web-interface/popular':{list:[view,{...candidate,is_ad:true}]},
   '/x/web-interface/popular/series/list':{list:[{number:12,name:'第十二期',url:'https://example.invalid'}]},
   '/x/web-interface/popular/series/one':{config:{number:12},list:[view]}
 })[u.pathname]}))
 const videos=await client.call('bili_user_videos',{uid:123,pn:2,ps:8,order:'click',keyword:'猫&mid=999'})
 assert.deepEqual([videos.uid,videos.page,videos.total,videos.count,videos.videos[0].title],[123,2,10,1,'测试标题'])
 assert.deepEqual(seen[1].u.searchParams.getAll('mid'),['123'])
 assert.equal(seen[1].u.searchParams.get('keyword'),'猫&mid=999')
 assert.equal(seen[1].u.searchParams.get('order'),'click')
 assert.equal((await client.call('bili_hot_videos',{pn:2})).videos[0].play,22)
 assert.equal(seen[2].u.search,'?pn=2&ps=20')
 const weeks=await client.call('bili_weekly_hot')
 assert.equal(weeks.list[0].number,12)
 assert.equal(Object.hasOwn(weeks.list[0],'url'),false)
 assert.equal((await client.call('bili_weekly_hot',{week:12})).list[0].bvid,bv)
 assert.equal(seen[4].u.search,'?number=12')
 assert.deepEqual(budget,['mcp:bili_user_videos'])
 assert.ok(seen.every(x=>x.u.origin==='https://api.bilibili.com'))
})
test('DSHM catalogs reject bad input before dispatch and reject mismatched pages, authors and late credentials',async t=>{
 let data
 const {client,seen,file}=backend(t,u=>({code:0,data:u.pathname.endsWith('/nav')?nav:data}))
 for(const [name,args] of [['bili_user_videos',{uid:0}],['bili_user_videos',{uid:3,order:'bad'}],['bili_weekly_hot',{week:-1}],['bili_hot_videos',{ps:51}]])
   await assert.rejects(client.call(name,args))
 assert.equal(seen.length,0)
 data={list:{vlist:[{...view,mid:333}]},page:{pn:1,count:1}}
 await assert.rejects(client.call('bili_user_videos',{uid:123}),/作者/)
 data.page.pn=3
 await assert.rejects(client.call('bili_user_videos',{uid:333}),/响应异常/)
 data={config:{number:4},list:[view]}
 await assert.rejects(client.call('bili_weekly_hot',{week:3}))
 data={list:[{title:'缺少视频标识'}]}
 await assert.rejects(client.call('bili_hot_videos'))
 const n=seen.length,job=client.call('bili_user_videos',{uid:123})
 writeFileSync(file,JSON.stringify({...login,sessdata:'changed'}))
 await assert.rejects(job)
 assert.equal(seen.length,n+1)
})

test('DSHM HTTPS: cancellation settles even if host request never emits an abort/error event',async t=>{
 const original=https.get
 t.after(()=>{https.get=original;syncBuiltinESMExports()})
 let requestDestroyed=0,responseDestroyed=0,late
 https.get=(url,options,callback)=>{
   late=callback
   const req=new EventEmitter()
   req.destroy=()=>{requestDestroyed++}
   return req
 }
 syncBuiltinESMExports()
 const controller=new AbortController()
 const pending=mobileGet('https://api.bilibili.com/x/fixture',{signal:controller.signal})
 controller.abort()
 await assert.rejects(pending,/连接失败或超时/)
 assert.equal(requestDestroyed,1)
 const response=new EventEmitter()
 response.destroy=()=>{responseDestroyed++}
 late(response)
 assert.equal(responseDestroyed,1)
})

test('mobile profile is bound to the requested UID and omits unavailable statistics',async t=>{
 const {client,seen}=backend(t,u=>({code:0,data:u.pathname.endsWith('/nav')?nav:{mid:123,name:'公开作者',sign:'记录自然',token:'omitted'}}))
 assert.deepEqual(await client.call('bili_user_info',{uid:123}),{uid:123,name:'公开作者',sign:'记录自然',partial:true})
 assert.equal(seen.at(-1).u.searchParams.get('mid'),'123')
 await assert.rejects(client.call('bili_user_info',{uid:124}))
 await assert.rejects(client.call('bili_user_info',{uid:0}))
})
test('mobile thread validates the parent, charges each page and keeps anonymous proof free of cookies and text',async t=>{
 const row=(rpid,root=20)=>({oid:view.aid,root,rpid,member:{mid:8,uname:'测试用户'},content:{message:'测试正文'}})
 let bad=false
 const {client,seen,budget}=backend(t,u=>({code:0,data:u.pathname.endsWith('/view')?view:
   {root:row(20),replies:[row(20+Number(u.searchParams.get('pn')),bad?99:20)]}}))
 const args={bvid:bv,root:20,target_rpid:22,num:1}
 const proof=await client.call('bili_comment_thread',{...args,public_view:true})
 assert.equal(proof.found,true);assert.equal(proof.pages_read,2);assert.equal(proof.observed.mid,'8')
 assert.ok(seen.every(r=>!r.options.headers.Cookie));assert.doesNotMatch(JSON.stringify(proof),/测试/)
 assert.equal(budget.length,2)
 const ordinary=await client.call('bili_comment_thread',args)
 assert.equal(ordinary.replies.length,2);assert.equal(ordinary.target_found,true)
 assert.equal(ordinary.replies[0].content,'测试正文')
 bad=true
 await assert.rejects(client.call('bili_comment_thread',args))
 const n=seen.length
 await assert.rejects(client.call('bili_comment_thread',{...args,public_view:true,target_rpid:0}))
 assert.equal(seen.length,n)
})

test('anonymous comment absence needs consistent pagination and a distinct reply count',async t=>{
 const root={rpid:20,member:{mid:1}}
 let page
 const {client}=backend(t,u=>({code:0,data:u.pathname.endsWith('/view')?view:{root,replies:[],page}}))
 const lookup=()=>client.call('bili_comment_thread',{bvid:bv,root:20,target_rpid:21,public_view:true})
 assert.equal((await lookup()).coverage,'partial')
 page={num:1,count:1}
 assert.equal((await lookup()).coverage,'partial')
 page.count=0
 assert.equal((await lookup()).coverage,'complete')
 page.num=2
 await assert.rejects(lookup())
})

test('DSHM captions select only metadata-verified part and never silently use part one',async t=>{
 const {client,seen}=backend(t,u=>{
   if(u.pathname==='/x/web-interface/view')return {code:0,data:{...view,pages:[{page:1,cid:56789},{page:2,cid:56790}]}}
   if(u.pathname==='/x/player/v2')return {code:0,data:{cid:56790,subtitle:{subtitles:[{lan:'ai-zh',subtitle_url:'//aisubtitle.hdslb.com/fixture'}]}}}
   if(u.pathname==='/fixture')return {body:[{content:'第二分P',from:2,to:3}]}
   throw Error(u.pathname)
 })
 const s=await client.call('bili_subtitle',{bvid:bv,part:2})
 assert.deepEqual([s.part,s.cid,s.timed_segments[0].startSeconds],[2,'56790',2])
 assert.equal(seen.find(x=>x.u.pathname==='/x/player/v2').u.searchParams.get('cid'),'56790')
 const n=seen.length
 await assert.rejects(client.call('bili_subtitle',{bvid:bv,part:3}),/响应异常/)
 assert.ok(seen.slice(n).every(x=>x.u.pathname!=='/x/player/v2'))
})
