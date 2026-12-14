import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {probeFFmpeg,testFFmpegDecode,readWhisperReadiness,openFFmpegInstaller,ffmpegInstallCommand,ffmpegInstallStatus} from '../lib/video-dependencies.mjs'
const html=readFileSync(new URL('../lib/management-console.html',import.meta.url),'utf8')
const ui=readFileSync(new URL('../lib/management-console.js',import.meta.url),'utf8')
const server=readFileSync(new URL('../index.js',import.meta.url),'utf8')
const mcp=readFileSync(new URL('../vendor/bilibili-mcp/mcp_server.py',import.meta.url),'utf8')

test('视觉模型区统一显示 FFmpeg/Whisper，评论梗图仅在评论页',()=>{
  for(const id of ['models-transcribe','models-asr-model','models-comment-memes','models-comment-memes-debug','models-whisper-last','models-ffmpeg-test'])
    assert.equal((html.match(new RegExp(`id="${id}"`,'g'))||[]).length,1,id)
  for(const id of ['bili-transcribe','bili-asr-model','bili-comment-memes','bili-comment-memes-debug'])
    assert.doesNotMatch(html,new RegExp('id="'+id+'"'))
  assert.match(html,/data-open-tab="models" data-open-anchor="video-aux-dependencies"/)
  const vision=html.slice(html.indexOf('id="models-vision-settings"'),html.indexOf('id="panel-comments"'))
  assert.match(vision,/id="video-aux-dependencies"/)
  assert.match(vision,/id="models-ffmpeg-install"/)
  assert.match(vision,/id="models-whisper-install"/)
  assert.doesNotMatch(vision,/id="models-comment-memes"/)
  const comments=html.slice(html.indexOf('<section id="panel-comments"'),html.indexOf('<section id="panel-meme"'))
  assert.match(comments,/id="models-comment-memes"/)
  assert.match(comments,/id="models-memes-save"/)
  assert.match(ui,/const loadVideoAux=async/)
  assert.match(ui,/models-aux-save/)
  assert.doesNotMatch(ui,/\['bili-transcribe','transcribe'\]/)
  assert.match(ui,/payload=\{transcribe:\$\('models-transcribe'\)/)
})
test('Whisper 模型选择必须实际传入 Python 转写，并有不包含正文的实际回执',()=>{
  assert.match(server,/BILI_ASR_ENABLED: cfg\.transcribe\?'1':'0', BILI_ASR_MODEL: cfg\.asrModel\|\|'small', BILI_ASR_LANGUAGE:cfg\.asrLanguage\|\|'auto'/)
  assert.match(server,/mcpKeyNow.*\$\{cfg\.asrModel\}/)
  assert.match(mcp,/\[str\(python\), str\(asr\), bv, '--json', '--model', model\]/)
  assert.match(mcp,/asr-last-run\.json/)
  assert.doesNotMatch(mcp,/payload\['text'\].*asr-last-run/)
  assert.match(server,/readWhisperReadiness\(\{stateDir,model:cfg.asrModel/)
})
test('FFmpeg availability is real version output; decode test is an actual ffmpeg invocation',()=>{
  assert.equal(probeFFmpeg({run:()=>({status:0,stdout:'malicious garbage'})}).available,false)
  assert.equal(probeFFmpeg({run:()=>({status:0,stdout:'ffmpeg version 7.0\n'})}).available,true)
  assert.equal(probeFFmpeg({run:()=>({status:1})}).available,false)
  const args=[]
  const run=(cmd,argv)=>{args.push([cmd,argv]);return {status:0,stdout:'ffmpeg version 7.0'}}
  assert.equal(testFFmpegDecode({run}).ok,true)
  assert.deepEqual(args.map(x=>x[0]),['ffmpeg','ffmpeg'])
  assert.ok(args[1][1].includes('lavfi'))
})
test('Whisper selected-model cache requires actual files; a hub dir alone is insufficient',()=>{
  const dir=mkdtempSync(join(tmpdir(),'video-dependencies-'))
  try{
    mkdirSync(join(dir,'.hf-cache','hub'),{recursive:true})
    assert.equal(readWhisperReadiness({stateDir:dir,model:'small',pythonAvailable:true,packageAvailable:true}).modelCached,false)
    const model=join(dir,'.hf-cache','hub','models--Systran--faster-whisper-small','snapshots','hash1')
    mkdirSync(model,{recursive:true})
    writeFileSync(join(model,'model.bin'),'model');writeFileSync(join(model,'config.json'),'{}')
    assert.equal(readWhisperReadiness({stateDir:dir,model:'small'}).modelCached,true)
    assert.equal(readWhisperReadiness({stateDir:dir,model:'medium'}).modelCached,false)
    writeFileSync(join(dir,'asr-last-run.json'),JSON.stringify({version:1,at:'2026-11-14T12:00:00Z',outcome:'success',model:'small',segments:21,text:'PRIVATE',bvid:'BV1234567890'}))
    const record=readWhisperReadiness({stateDir:dir,model:'small'}).lastRun
    assert.deepEqual(Object.keys(record).sort(),['at','model','outcome','reason','segments'])
    assert.equal(record.segments,21)
    assert.doesNotMatch(JSON.stringify(record),/PRIVATE|BV123/)
  }finally{rmSync(dir,{recursive:true,force:true})}
})
test('FFmpeg Windows winget is fixed, and macOS/Linux package commands never accept user input',async()=>{
  assert.match(ffmpegInstallCommand({platform:'darwin',run:()=>({status:0}),exists:x=>x==='/opt/homebrew/bin/brew'}).binary,/brew/)
  assert.deepEqual(ffmpegInstallCommand({platform:'linux',run:cmd=>({status:['pkexec','apt-get'].includes(cmd)?0:1})}).args,['apt-get','install','-y','ffmpeg'])
  assert.equal(ffmpegInstallCommand({platform:'darwin',run:()=>({status:1})}).error.includes('Homebrew'),true)
  assert.equal((await openFFmpegInstaller({platform:'win32',run:()=>({status:1})})).ok,false)
  let launch=[]
  const res=await openFFmpegInstaller({platform:'win32',run:()=>({status:0}),spawn:(exe,args,options)=>{
    launch=[exe,args,options]
    const handlers={}
    const child={stderr:{on(){}},once(k,fn){handlers[k]=fn; if(k==='close')queueMicrotask(()=>fn(0))}}
    return child
  }})
  assert.equal(res.ok,true);assert.equal(res.opened,true)
  assert.equal(launch[0],'powershell.exe')
  assert.equal(launch[2].shell,false)
  assert.match(launch[1].join(' '),/Start-Process.*powershell\.exe/)
  const b64=/EncodedCommand','([^']+)'/.exec(launch[1].join(' '))?.[1]
  assert.ok(b64)
  const script=Buffer.from(b64,'base64').toString('utf16le')
  assert.match(script,/winget install --id Gyan\.FFmpeg\.Essentials --exact --source winget/)
  assert.doesNotMatch(script,/Invoke-WebRequest|\$env:|Set-ExecutionPolicy|--silent/i)
})

test('existing Whisper model paths are explicit; files and environment are independent',()=>{
 const dir=mkdtempSync(join(tmpdir(),'whisper-reuse-'))
 try{
  const cached=join(dir,'.hf-cache','hub','models--Systran--faster-whisper-small','snapshots','snapshot'),custom=join(dir,'custom')
  for(const p of [cached,custom]){mkdirSync(p,{recursive:true});writeFileSync(join(p,'model.bin'),'model');writeFileSync(join(p,'config.json'),'{}')}
  const found=readWhisperReadiness({stateDir:dir});assert.equal(found.modelDirectory,cached);assert.equal(found.environmentReady,false)
  assert.equal(readWhisperReadiness({stateDir:dir,modelPath:custom,pythonAvailable:true,packageAvailable:true}).modelDirectory,custom)
  const invalid=readWhisperReadiness({stateDir:dir,modelPath:join(dir,'missing')});assert.equal(invalid.modelCached,false);assert.equal(invalid.modelDirectory,null)
  rmSync(join(cached,'model.bin'));mkdirSync(join(cached,'model.bin'));assert.equal(readWhisperReadiness({stateDir:dir}).modelCached,false)
  assert.match(ui,/安装转写依赖（复用已有模型）/);assert.match(ui,/实际加载：/);assert.match(html,/small · 约 485 MB/)
  assert.match(server,/if\(!assets.modelCached\)/);assert.match(server,/spawnPythonProbe\(\{python:py,modelDir:assets.modelDirectory/)
 }finally{rmSync(dir,{recursive:true,force:true})}
})


test('Linux FFmpeg package manager terminated by OS signal is reported as failure, never exit zero',async()=>{
 const {EventEmitter}=await import('node:events');const child=new EventEmitter()
 const run=cmd=>({status:['pkexec','apt-get'].includes(cmd)?0:1})
 const result=await openFFmpegInstaller({platform:'linux',run,spawn:()=>child});assert.equal(result.started,true);assert.equal(ffmpegInstallStatus().phase,'installing')
 child.emit('close',null,'SIGTERM');await new Promise(r=>setImmediate(r))
 assert.equal(ffmpegInstallStatus().phase,'failed');assert.match(ffmpegInstallStatus().result,/SIGTERM/);assert.doesNotMatch(ffmpegInstallStatus().result,/退出码 0/)
})

test('Linux installer preflight failure remains visible in the existing status after refresh without starting an install process',async()=>{
 const run=()=>({status:1,error:{code:'ENOENT'}});let starts=0
 const result=await openFFmpegInstaller({platform:'linux',run,spawn:()=>{starts++;throw Error('unexpected spawn')}})
 assert.equal(result.ok,false);assert.match(result.error,/pkexec/);assert.equal(starts,0)
 const status=ffmpegInstallStatus();assert.equal(status.platform,'linux');assert.equal(status.phase,'failed');assert.equal(status.result,result.error);assert.equal(status.startedAt,null);assert.ok(status.finishedAt)
})

test('Go Ubuntu FFmpeg uses native apt without polkit only for the real root engine, retaining desktop policy',()=>{
 const env={DSH_GO_RUNTIME_ROOT:'/data/go/ubuntu'};const probes=[]
 const run=cmd=>{probes.push(cmd);return {status:cmd==='/usr/bin/apt-get'?0:1}}
 const go=ffmpegInstallCommand({platform:'linux',env,uid:0,run});assert.equal(go.binary,'/usr/bin/apt-get');assert.equal(go.go,true);assert.ok(go.args.includes('--no-remove'));assert.ok(go.args.includes('--no-upgrade'));assert.equal(go.args.at(-1),'ffmpeg');assert.deepEqual(probes,['/usr/bin/apt-get'])
 assert.match(ffmpegInstallCommand({platform:'linux',env,uid:1000,run}).error,/不是 root/)
 assert.match(ffmpegInstallCommand({platform:'linux',env:{},uid:0,run}).error,/pkexec/)
})
test('Go apt refreshes a stale package index once and confirms actual FFmpeg decode',async()=>{
 const calls=[];let installed=false;const env={DSH_GO_RUNTIME_ROOT:'/data/go/ubuntu'}
 const run=(cmd,args)=>cmd==='/usr/bin/apt-get'?{status:0}:installed?{status:0,stdout:'ffmpeg version 6.1'}:{status:1}
 const execute=async(cmd,args,opts)=>{calls.push({cmd,args,opts});if(calls.length===1)throw Object.assign(Error('stale'),{stderr:'E: Unable to locate package ffmpeg',code:100});if(args.includes('install'))installed=true;return {stdout:''}}
 const r=await openFFmpegInstaller({platform:'linux',env,uid:0,run,execute});assert.equal(r.started,true);await new Promise(r=>setImmediate(r));assert.equal(ffmpegInstallStatus().phase,'finished');assert.match(ffmpegInstallStatus().result,/解码自测通过/);assert.equal(calls.length,3);assert.ok(calls[1].args.includes('update'));assert.ok(calls.every(x=>x.cmd==='/usr/bin/apt-get'&&x.opts.shell===false&&x.opts.env.DEBIAN_FRONTEND==='noninteractive'))
})
test('Go apt exit zero alone does not prove FFmpeg readiness; actual decode failure is visible',async()=>{
 const env={DSH_GO_RUNTIME_ROOT:'/data/go/ubuntu'};let installed=false
 const run=(cmd,args)=>cmd==='/usr/bin/apt-get'?{status:0}:installed&&args[0]==='-version'?{status:0,stdout:'ffmpeg version 6.1'}:{status:1}
 await openFFmpegInstaller({platform:'linux',env,uid:0,run,execute:async()=>{installed=true;return {}}});await new Promise(r=>setImmediate(r));assert.equal(ffmpegInstallStatus().phase,'failed');assert.match(ffmpegInstallStatus().result,/解码自测未通过/)
})


test('Go apt native stream progress is real, split-line safe, sanitized, and clears on decoded completion',async()=>{
 const {PassThrough}=await import('node:stream');const stream=new PassThrough();let resolve,installed=false
 const task=new Promise(r=>{resolve=r});task.child={stdout:stream};const env={DSH_GO_RUNTIME_ROOT:'/data/go/ubuntu'}
 const run=(cmd,args)=>cmd==='/usr/bin/apt-get'?{status:0}:installed?{status:0,stdout:'ffmpeg version 6.1'}:{status:1}
 const r=await openFFmpegInstaller({platform:'linux',env,uid:0,run,execute:()=>task});assert.equal(r.started,true);assert.ok(r.startedAt);assert.equal(ffmpegInstallStatus().percent,null)
 stream.write('dlstatus:1:42.');stream.write('5:fixture-secret\n');assert.equal(ffmpegInstallStatus().percent,42.5);assert.equal(ffmpegInstallStatus().progressKind,'download')
 stream.write('pmstatus:ffmpeg:arm64:12.5:fixture-secret\n');assert.equal(ffmpegInstallStatus().percent,12.5);assert.equal(ffmpegInstallStatus().progressKind,'packages');assert.doesNotMatch(JSON.stringify(ffmpegInstallStatus()),/fixture-secret/)
 stream.write('pmstatus:ffmpeg:arm64:150:fixture-secret\n');assert.equal(ffmpegInstallStatus().percent,12.5)
 installed=true;resolve({});await new Promise(r=>setImmediate(r));assert.equal(ffmpegInstallStatus().phase,'finished');assert.equal(ffmpegInstallStatus().percent,null);assert.match(ffmpegInstallStatus().result,/解码自测通过/)
})

test('DSHA Ubuntu root uses the same managed apt flow, not generic ARM64 or Android',()=>{
 const env={DSHA_MANAGED_PACKAGE_PROOFS_SHA256:'a'.repeat(64)};const run=cmd=>({status:cmd==='/usr/bin/apt-get'?0:1});const opts={platform:'linux',arch:'arm64',env,uid:0,run};
 const cmd=ffmpegInstallCommand(opts);assert.equal(cmd.binary,'/usr/bin/apt-get');assert.equal(cmd.managedUbuntu,'DSHA 内置 Ubuntu');assert.equal(cmd.go,false);assert.ok(cmd.args.includes('--no-remove'));assert.ok(cmd.args.includes('--no-upgrade'));
 assert.match(ffmpegInstallCommand({...opts,uid:1000}).error,/不是 root/);assert.match(ffmpegInstallCommand({...opts,env:{}}).error,/pkexec/);assert.match(ffmpegInstallCommand({...opts,arch:'x64'}).error,/pkexec/);assert.match(ffmpegInstallCommand({...opts,platform:'android'}).error,/暂无受控/);
});
test('DSHA apt progress and terminal decode receipt preserve real readiness',async()=>{
 const env={DSHA_MANAGED_PACKAGE_PROOFS_SHA256:'a'.repeat(64)};let installed=false;const calls=[];
 const run=(cmd,args)=>cmd==='/usr/bin/apt-get'?{status:0}:installed?{status:0,stdout:'ffmpeg version 6.1'}:{status:1};
 const execute=async(cmd,args,opts)=>{calls.push(args);if(calls.length===1)throw Object.assign(Error('stale'),{stderr:'E: Unable to locate package ffmpeg',code:100});if(args.includes('install'))installed=true;return {stdout:''}};
 const r=await openFFmpegInstaller({platform:'linux',arch:'arm64',env,uid:0,run,execute});assert.equal(r.started,true);await new Promise(r=>setImmediate(r));assert.equal(ffmpegInstallStatus().phase,'finished');assert.match(ffmpegInstallStatus().result,/DSHA.*解码自测通过/);assert.equal(calls.length,3);assert.ok(calls[1].includes('update'));
});
