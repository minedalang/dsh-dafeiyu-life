import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {callScopedDshVision} from './fixtures/retired-headless/scoped-dsh-vision-read.mjs'
import {McpClient} from '../lib/mcp.mjs'

const env={BILI_VISION_DSH_ARGV:JSON.stringify(['C:/trusted/DSH.exe','--profile','headless','--patch','C:/home/headless-vision-overlay.yml']),
  BILI_VISION_ENABLED:'1',BILI_VISION_MODE:'independent_dsh',BILI_MCP_TOOLS:'bili_preview_vision',
  BILI_VISION_HOST_REQUIRED:'1'}
const args={bvid:'BV1234567890',perception_source:'adaptive',view_depth:'deep',capture_for_debug:true}
const read=rel=>readFileSync(new URL('../'+rel,import.meta.url),'utf8')

test('DSH 视频 Debug 单次专用 MCP 获得真实路由与临时宿主能力、完成后释放令牌',async()=>{
  let closed=0,stopped=0,seen={}
  const result=await callScopedDshVision({command:'python',script:'C:/home/mcp_server.py',home:'C:/home',env,args,
    startHost:async()=>({env:{BILI_VISION_HOST_PORT:'18219',BILI_VISION_HOST_TOKEN:'f'.repeat(64)},close:async()=>{closed++}}),
    makeClient:cfg=>{seen.config=cfg;return {call:async(name,payload,options)=>{
      seen.name=name;seen.args=payload;seen.options=options
      return {ok:true,status:'analyzed',description:'真实图片模型回执'}
    },stop:()=>{stopped++}}}})
  assert.deepEqual(result,{ok:true,status:'analyzed',description:'真实图片模型回执'})
  assert.equal(seen.name,'bili_preview_vision')
  assert.deepEqual(seen.args,args)
  assert.equal(seen.config.env.BILI_VISION_DSH_ARGV,env.BILI_VISION_DSH_ARGV)
  assert.equal(seen.config.env.BILI_MCP_TOOLS,'bili_preview_vision')
  assert.equal(seen.config.env.BILI_VISION_HOST_TOKEN,'f'.repeat(64))
  assert.equal(seen.config.env.BILI_VISION_HOST_PORT,'18219')
  assert.equal(seen.options.timeoutMs,250000)
  assert.equal(stopped,1);assert.equal(closed,1)
})

test('没有真实 DSH 路由绝不启动 MCP 或宿主，也不误认为用户验收失败',async()=>{
  let starts=0
  await assert.rejects(()=>callScopedDshVision({command:'python',script:'C:/home/mcp_server.py',home:'C:/home',
    env:{...env,BILI_VISION_DSH_ARGV:''},startHost:async()=>{starts++}}),/执行路由未配置/)
  assert.equal(starts,0)
})

test('Windows 受限执行能力缺失，不允许回退到旧 Python Bridge',async()=>{
  let clientStarted=false
  await assert.rejects(()=>callScopedDshVision({command:'python',script:'mcp_server.py',home:'C:/home',env,
    makeClient:()=>{clientStarted=true},startHost:async()=>null}),/宿主执行能力不可用/)
  assert.equal(clientStarted,false)
})

test('MCP 返回失败、返回无效内容、抛出异常，均要关闭宿主与子进程',async()=>{
  for(const kind of ['mcp-failed','bad-result','exception']){
    let stopped=0,closed=0
    const makeClient=()=>({call:async()=>{
      if(kind==='exception')throw Error('runtime failed')
      return kind==='bad-result'?{status:'analyzed'}:{ok:false,status:'vision_config_error'}
    },stop:()=>stopped++})
    const opts={command:'python',script:'mcp_server.py',home:'C:/home',env,args,
      makeClient,startHost:async()=>({env:{BILI_VISION_HOST_TOKEN:'a'.repeat(64),BILI_VISION_HOST_PORT:'1278'},close:async()=>closed++})}
    if(kind==='mcp-failed')assert.deepEqual(await callScopedDshVision(opts),{ok:false,status:'vision_config_error'})
    else await assert.rejects(()=>callScopedDshVision(opts))
    assert.equal(stopped,1);assert.equal(closed,1)
  }
})

test('管理页区分保存、图片人工认可与真实视频全链路；保存相同路由不撤销已认可结果',()=>{
  const ui=read('lib/management-console.js'),host=read('index.js')
  assert.match(ui,/请测试当前模型并核对回答/)
  assert.doesNotMatch(ui,/人工识图已认可；还需|再运行视频全链路 Debug/)
  assert.match(ui,/图片识别已认可，视频感知未开启/)
  assert.match(host,/const scopedDshVision=toolName==='bili_preview_vision'/)
  assert.match(host,/callPluginScopedDshVision\(args,opts\)/)
  assert.match(host,/callScopedHostVision\(\{llm:native,selection:selected,custom:route,command:runtime.path/)
  assert.match(host,/home:stateDir,args,isCurrent:current,signal:opts\?\.signal/)
  assert.doesNotMatch(host,/dshVisionReview\.clear\(\)\s*\n\s*if\(body\?\.socialOutreachEnabled/)
})

test('真实 MCP 子进程握手能收到单次 DSH 路由与受限宿主令牌（不访问 B站）',async()=>{
  const {mkdtempSync,writeFileSync,rmSync}=await import('node:fs')
  const {tmpdir}=await import('node:os')
  const {join}=await import('node:path')
  const directory=mkdtempSync(join(tmpdir(),'dafeiyu-vision-scoped-mcp-'))
  const server=join(directory,'fake-mcp.mjs')
  writeFileSync(server,`let buffer='';process.stdin.setEncoding('utf8');
process.stdin.on('data',chunk=>{buffer+=chunk;let idx;while((idx=buffer.indexOf('\\n'))>=0){
 const line=buffer.slice(0,idx);buffer=buffer.slice(idx+1);if(!line)continue;
 const request=JSON.parse(line);if(request.id===undefined)continue;
 const payload=request.method==='initialize'?{capabilities:{},serverInfo:{name:'fake'}}:
 {content:[{type:'text',text:JSON.stringify({ok:true,status:'analyzed',
  route:process.env.BILI_VISION_DSH_ARGV,host:process.env.BILI_VISION_HOST_TOKEN,
  tool:request.params.name,tools:process.env.BILI_MCP_TOOLS})}]};
 process.stdout.write(JSON.stringify({jsonrpc:'2.0',id:request.id,result:payload})+'\\n')
}})`)
  try{
    let closed=0
    const returned=await callScopedDshVision({command:process.execPath,script:server,home:directory,env,args,
      startHost:async()=>({env:{BILI_VISION_HOST_PORT:'19201',BILI_VISION_HOST_TOKEN:'f'.repeat(64)},close:async()=>closed++})})
    assert.equal(returned.ok,true)
    assert.equal(returned.status,'analyzed')
    assert.equal(returned.route,env.BILI_VISION_DSH_ARGV)
    assert.equal(returned.host,'f'.repeat(64))
    assert.equal(returned.tool,'bili_preview_vision')
    assert.equal(returned.tools,'bili_preview_vision')
    assert.equal(closed,1)
  }finally{rmSync(directory,{recursive:true,force:true})}
})


test('一次性 MCP 读取结束后等待子进程 stdio 关闭，临时文件可安全清理',async()=>{
  const {mkdtempSync,writeFileSync,rmSync}=await import('node:fs')
  const {tmpdir}=await import('node:os')
  const {join}=await import('node:path')
  const dir=mkdtempSync(join(tmpdir(),'dafeiyu-mcp-close-'))
  try{
    const fixture=join(dir,'stdio-server.mjs')
    writeFileSync(fixture,`let buffer='';process.stdin.setEncoding('utf8');
process.stdin.on('data',part=>{buffer+=part;let pos;while((pos=buffer.indexOf('\\n'))>=0){
 const line=buffer.slice(0,pos);buffer=buffer.slice(pos+1);if(!line)continue;
 const msg=JSON.parse(line);if(msg.id!==undefined)process.stdout.write(JSON.stringify({jsonrpc:'2.0',id:msg.id,result:{capabilities:{},serverInfo:{name:'mock'}}})+'\\n')
}})`)
    const client=new McpClient({command:process.execPath,args:[fixture],cwd:dir})
    await client.start()
    const child=client.proc
    assert.ok(child?.pid)
    await client.stopAndWait()
    assert.ok(child.exitCode!==null||child.signalCode!==null,'等待真实子进程退出，不只是发出 kill')
    assert.equal(client.running,false)
  }finally{rmSync(dir,{recursive:true,force:true})}
})

test('MCP 可执行文件不存在时立即拒绝而非等待请求超时',async()=>{
  const {mkdtempSync,rmSync}=await import('node:fs')
  const {tmpdir}=await import('node:os')
  const {join}=await import('node:path')
  const dir=mkdtempSync(join(tmpdir(),'dafeiyu-mcp-spawn-error-'))
  try{
    const client=new McpClient({command:join(dir,'missing-executable'),cwd:dir})
    await assert.rejects(()=>client.start(),/MCP 子进程无法启动/)
    assert.equal(client.running,false)
  }finally{rmSync(dir,{recursive:true,force:true})}
})


test('dev110 DSH scoped worker rechecks original scope after startup before request and closes both owners',async()=>{
 const {videoReadDiagnostic}=await import('../lib/video-visual-failure.mjs')
 let current=true,calls=0,closed=0,stopped=0
 const opts={command:'python',script:'mcp_server.py',home:'C:/home',env,args,isCurrent:()=>current,
  startHost:async()=>({env:{BILI_VISION_HOST_TOKEN:'a'.repeat(64),BILI_VISION_HOST_PORT:'1278'},close:async()=>{closed++}}),
  makeClient:()=>({call:async(_name,_args,options)=>{current=false;assert.equal(options.beforeRequest(),true);calls++;return {ok:true}},stop:()=>{stopped++}})}
 await assert.rejects(callScopedDshVision(opts),e=>videoReadDiagnostic(e).code==='vision-scope-changed')
 assert.equal(calls,0);assert.equal(closed,1);assert.equal(stopped,1)
})


test('dev110 visual diagnostic uses real MCP transport stage and suppresses provider raw text',async()=>{
 const {videoReadDiagnostic,videoWorkerFailure}=await import('../lib/video-visual-failure.mjs')
 const {mkdtempSync,writeFileSync,rmSync}=await import('node:fs')
 const {tmpdir}=await import('node:os');const {join}=await import('node:path')
 const dir=mkdtempSync(join(tmpdir(),'dafeiyu-mcp-stage-'))
 const fake=join(dir,'mock.mjs')
 writeFileSync(fake,String.raw`let buffer='';process.stdin.setEncoding('utf8');process.stdin.on('data',chunk=>{buffer+=chunk;let p;while((p=buffer.indexOf('\n'))>=0){const line=buffer.slice(0,p);buffer=buffer.slice(p+1);if(!line)continue;const q=JSON.parse(line);if(q.id===undefined)continue;if(q.method==='initialize')console.log(JSON.stringify({jsonrpc:'2.0',id:q.id,result:{capabilities:{},serverInfo:{name:'test'}}}));else if(q.params.arguments.kind==='rpc')console.log(JSON.stringify({jsonrpc:'2.0',id:q.id,error:{code:-32000,message:'SECRET RPC output'}}));else if(q.params.arguments.kind==='tool')console.log(JSON.stringify({jsonrpc:'2.0',id:q.id,result:{isError:true,content:[{type:'text',text:'SECRET tool output'}]}}));else if(q.params.arguments.kind==='close')process.exit(1)}})`)
 try{
  const missing=new McpClient({command:join(dir,'missing-python-executable'),cwd:dir});try{await assert.rejects(missing.call('bili_preview_vision'),e=>videoReadDiagnostic(videoWorkerFailure(e,'safe')).code==='vision-worker-spawn-failed')}finally{await missing.stopAndWait()}
  for(const [kind,code] of [['rpc','vision-worker-rpc-error'],['tool','vision-worker-tool-error'],['timeout','vision-worker-request-timeout'],['close','vision-worker-closed']]){
   const client=new McpClient({command:process.execPath,args:[fake],cwd:dir})
   try{await assert.rejects(client.call('bili_preview_vision',{kind},{timeoutMs:kind==='timeout'?35:5000}),e=>{
    const err=videoWorkerFailure(e,'safe');assert.equal(err.message,'safe');assert.equal(videoReadDiagnostic(err).code,code);assert.doesNotMatch(JSON.stringify(videoReadDiagnostic(err)),/SECRET/);return true
   })}finally{await client.stopAndWait()}
  }
 }finally{rmSync(dir,{recursive:true,force:true})}
})

test('dev146 两个并发读取共同等待真实子进程握手',async()=>{
 const worker=`const rl=require('readline').createInterface({input:process.stdin});let ready=false;rl.on('line',line=>{const m=JSON.parse(line);const send=x=>console.log(JSON.stringify({jsonrpc:'2.0',id:m.id,...x}));if(m.method==='initialize')setTimeout(()=>send({result:{}}),120);else if(m.method==='notifications/initialized')ready=true;else if(m.method==='tools/call')send(ready?{result:{content:[{text:'{"ok":true}'}]}}:{error:{code:-32000,message:'fixture-before-initialized'}})});`
 const c=new McpClient({command:process.execPath,args:['-e',worker]});try{assert.deepEqual(await Promise.all([c.call('first',{}, {timeoutMs:2000}),c.call('second',{}, {timeoutMs:2000})]),[{ok:true},{ok:true}])}finally{await c.stopAndWait()}
})

test('宿主远程视觉专用 worker 只获得一次实际模型调用且全部图片依序交付',async()=>{
  const {callScopedHostVision}=await import('../lib/scoped-host-vision-read.mjs')
  const seen=[];let closed=0
  const jpeg=Buffer.from([255,216,255,217]).toString('base64')
  const jpeg2=Buffer.from([255,216,1,255,217]).toString('base64')
  const llm={async *stream(request){seen.push(request);yield {type:'text-delta',text:'VISION_DESC: fixture'};yield {type:'finish',reason:{kind:'stop'}}}}
  const output=await callScopedHostVision({llm,custom:{provider:'fixture',model:'visual'},command:'python',script:'mcp_server.py',home:'.',isCurrent:()=>true,
    makeClient:config=>({call:async(tool,args,opts)=>{
      assert.equal(config.env.BILI_VISION_DSH_ARGV,'');assert.equal(config.env.BILI_MCP_TOOLS,'bili_preview_vision');assert.equal(opts.beforeRequest(),true)
      const url=`http://127.0.0.1:${config.env.BILI_HOST_VISION_PORT}/vision`
      const payload={method:'POST',body:JSON.stringify({provider:'other',model:'other',prompt:'观察实际图片',images:[{mimeType:'image/jpeg',data:jpeg},{mimeType:'image/jpeg',data:jpeg2}]})}
      assert.equal((await fetch(url,payload)).status,403)
      const authorized={...payload,headers:{authorization:'Bearer '+config.env.BILI_HOST_VISION_TOKEN}}
      const response=await fetch(url,authorized);assert.equal(response.status,200);assert.equal((await response.json()).answer,'VISION_DESC: fixture')
      assert.equal((await fetch(url,authorized)).status,403)
      return {ok:true,status:'analyzed'}
    },stopAndWait:async()=>{closed++}})})
  assert.equal(output.ok,true);assert.equal(seen.length,1);assert.equal(closed,1)
  assert.equal(seen[0].provider,'fixture');assert.equal(seen[0].model,'visual');assert.deepEqual(seen[0].tools,[])
  assert.deepEqual(seen[0].messages[0].content.slice(1).map(x=>x.data),[jpeg,jpeg2])
})

test('宿主视觉账号范围失效后拒绝模型调用并排空 worker',async()=>{
  const {callScopedHostVision}=await import('../lib/scoped-host-vision-read.mjs')
  let current=true,closed=0,called=0
  await assert.rejects(callScopedHostVision({llm:{async *stream(){called++}},custom:{provider:'fixture',model:'visual'},command:'python',script:'mcp_server.py',home:'.',isCurrent:()=>current,
    makeClient:()=>({call:async(_tool,_args,opts)=>{current=false;opts.beforeRequest()},stopAndWait:async()=>closed++})}))
  assert.equal(called,0);assert.equal(closed,1)
})

test('真实 MCP 子进程使用 Python 宿主图片传输函数，不启动 DSH CLI（离线）',async()=>{
  const {callScopedHostVision}=await import('../lib/scoped-host-vision-read.mjs')
  const {mkdtempSync,writeFileSync,rmSync}=await import('node:fs')
  const {tmpdir}=await import('node:os');const {join}=await import('node:path');const {fileURLToPath}=await import('node:url')
  const {spawnSync}=await import('node:child_process')
  const candidates=[process.env.PYTHON,'python3','python'].filter(Boolean)
  const python=candidates.find(x=>spawnSync(x,['-c','import sys'],{stdio:'ignore'}).status===0)
  // The Python suite independently exercises this function; Node-only
  // installations must not need Python just to import the host bridge.
  if(!python)return
  const dir=mkdtempSync(join(tmpdir(),'dafeiyu-host-vision-python-'))
  try{
    const script=join(dir,'fixture.py')
    writeFileSync(script,`import sys,json,base64\nsys.path.insert(0,${JSON.stringify(fileURLToPath(new URL('../lib/',import.meta.url)))})\nfrom vision_dsh import infer_via_host\nfor line in sys.stdin:\n q=json.loads(line)\n if 'id' not in q:continue\n if q['method']=='initialize':result={'capabilities':{},'serverInfo':{'name':'offline'}}\n else:\n  answer=infer_via_host('fixture observations',[{'bytes':bytes([255,216,1,255,217])},{'bytes':bytes([255,216,2,255,217])}])\n  result={'content':[{'type':'text','text':json.dumps({'ok':True,'description':answer})}]}\n print(json.dumps({'jsonrpc':'2.0','id':q['id'],'result':result}),flush=True)\n`)
    const received=[];const llm={async *stream(req){received.push(req);yield {type:'text-delta',text:'VISION_DESC: offline'};yield {type:'finish',reason:{kind:'stop'}}}}
    const out=await callScopedHostVision({llm,custom:{provider:'p',model:'m'},command:python,script,home:dir,isCurrent:()=>true,timeoutMs:10000})
    assert.equal(out.description,'VISION_DESC: offline');assert.equal(received.length,1)
    assert.deepEqual(received[0].messages[0].content.slice(1).map(x=>Buffer.from(x.data,'base64')[2]),[1,2])
    // Compose the exact round bridge and scoped worker used by legacy runDuty.
    const {startNativeVisionRoundHost}=await import('../lib/scoped-native-vision-read.mjs')
    let selected=false
    const round=await startNativeVisionRoundHost({isCurrent:()=>true,isSelected:bvid=>selected&&bvid==='BV1234567890',
      observe:(args,opts)=>callScopedHostVision({llm,custom:{provider:'p',model:'m'},command:python,script,home:dir,args,...opts,timeoutMs:10000})})
    try{
      const request=()=>fetch('http://127.0.0.1:'+round.env.DSH_NATIVE_ROUND_PORT+'/observe',{method:'POST',headers:{authorization:'Bearer '+round.env.DSH_NATIVE_ROUND_TOKEN},body:JSON.stringify({bvid:'BV1234567890',view_depth:'deep'})})
      assert.equal((await request()).status,403);assert.equal(received.length,1)
      selected=true;const res=await request();assert.equal(res.status,200);assert.equal((await res.json()).description,'VISION_DESC: offline')
      assert.equal(received.length,2);assert.deepEqual(received[1].messages[0].content.slice(1).map(x=>Buffer.from(x.data,'base64')[2]),[1,2])
    }finally{await round.close()}
  }finally{rmSync(dir,{recursive:true,force:true})}
})


test('真实宿主视觉调用失败保留原采样回执及宿主运行阶段，不泄漏供应商错误',async()=>{
 const {callScopedHostVision}=await import('../lib/scoped-host-vision-read.mjs');let calls=0,closed=0
 const llm={async *stream(){calls++;throw Error('fixture-secret-provider')}}
 const r=await callScopedHostVision({llm,custom:{provider:'p',model:'m'},command:'python',script:'mcp_server.py',home:'.',isCurrent:()=>true,
  makeClient:config=>({call:async()=>{const res=await fetch('http://127.0.0.1:'+config.env.BILI_HOST_VISION_PORT+'/vision',{method:'POST',headers:{authorization:'Bearer '+config.env.BILI_HOST_VISION_TOKEN},body:JSON.stringify({prompt:'fixture',images:[{mimeType:'image/jpeg',data:Buffer.from([255,216,255,217]).toString('base64')}]})});assert.equal(res.status,503);assert.doesNotMatch(await res.text(),/fixture-secret/);return {ok:false,status:'vision_incomplete',visionBoardReceipts:[{status:'failed'}]}},stopAndWait:async()=>closed++})})
 assert.equal(calls,1);assert.equal(closed,1);assert.equal(r.status,'vision_incomplete');assert.deepEqual(r.readDiagnostic,{code:'vision-dsh-unclassified',stage:'runtime'});assert.equal(r.visionBoardReceipts.length,1);assert.doesNotMatch(JSON.stringify(r),/fixture-secret/)
})

test('宿主视频按原顺序使用附件，准备失败、撤权和上游异常均不二次提交',async()=>{
 const {callScopedHostVision}=await import('../lib/scoped-host-vision-read.mjs')
 const {videoObservationOutcome,explainVideoVisionFailure}=await import('../lib/video-visual-failure.mjs')
 const {LifeResourceAdmissionError}=await import('../lib/life-resource-scheduler.mjs')
 const images=[1,2].map(n=>({mimeType:'image/jpeg',data:Buffer.from([255,216,n,255,217]).toString('base64')}))
 for(const mode of ['ok','attachment','authentication','rate-limited','timeout','empty','truncated','revoked','image-input','admission']){
   let current=true,calls=0,wire
   const saved=[]
   const attachmentStore={async saveImage({data,mediaType}){
     saved.push(data[2])
     if(mode==='revoked')current=false
     if(mode==='attachment'&&saved.length===2)throw Error('private-provider')
     return {ref:{attachmentId:'fixture-'+data[2],mediaType}}
   }}
   const llm={async *stream(req){
     calls++
     assert.deepEqual(req.tools,[])
     assert.deepEqual(req.messages[0].content.slice(1),[1,2].map(id=>({type:'image',attachment:{attachmentId:'fixture-'+id,mediaType:'image/jpeg'}})))
     if(mode==='timeout')throw Object.assign(Error('private-provider'),{code:'TIMEOUT'})
     if(['authentication','rate-limited'].includes(mode)){
       yield {type:'finish',reason:{kind:'error',failure:{status:mode==='authentication'?401:429,message:'private-provider'}}}
       return
     }
     if(mode!=='empty')yield {type:'text-delta',text:'observed'}
     yield {type:'finish',reason:{kind:mode==='truncated'?'max-tokens':'stop'}}
   }}
   if(mode==='image-input')llm.listModels=async()=>[{id:'m',inputModalities:['text']}]
   const run=()=>callScopedHostVision({llm,custom:{provider:'p',model:'m'},attachmentStore,isCurrent:()=>current,
     ...(mode==='admission'?{invoke:()=>{throw new LifeResourceAdmissionError('life-resource-wait-timeout')}}:{}),
     makeClient:({env})=>({async call(){
       const r=await fetch('http://127.0.0.1:'+env.BILI_HOST_VISION_PORT+'/vision',{method:'POST',headers:{authorization:'Bearer '+env.BILI_HOST_VISION_TOKEN},body:JSON.stringify({prompt:'probe',images})})
       wire=await r.json()
       return {ok:r.ok,status:r.ok?'analyzed':'subagent_error'}
     }})})
   if(mode==='revoked'){await assert.rejects(run(),e=>e.code==='vision-scope-changed');assert.deepEqual(saved,[1]);assert.equal(calls,0);continue}
   const result=await run()
   assert.equal(calls,['image-input','admission','attachment'].includes(mode)?0:1,mode)
   assert.deepEqual(saved,['image-input','admission'].includes(mode)?[]:[1,2],mode)
   if(mode==='ok'){assert.deepEqual(wire,{ok:true,answer:'observed'});assert.equal(result.readDiagnostic,undefined);continue}
   const code='vision-dsh-'+mode
   assert.deepEqual(wire,{ok:false,code,protocol:'attachment-ref'})
   assert.equal(videoObservationOutcome(result).code,code)
   assert.equal(explainVideoVisionFailure(result).code,code)
   assert.doesNotMatch(JSON.stringify(result),/private-provider|fixture-|observed/)
 }
 const index=read('index.js')
 assert.match(index,/callScopedHostVision\(\{llm:native,[^]*?attachmentStore:hostAttachmentStore\(ctx\),\s*env:visionEnv/)
})
