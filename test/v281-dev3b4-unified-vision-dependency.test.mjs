import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,existsSync,mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {EventEmitter} from 'node:events'
import {createLocalVisionModelManager} from '../lib/local-vision-model-manager.mjs'
import {ensureOllamaService,ollamaExecutable,parseOllamaListeners,inspectOllamaListeners} from '../lib/ollama-service.mjs'
import {ffmpegInstallCommand} from '../lib/video-dependencies.mjs'
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8')
const sha=d=>'sha256:'+d.repeat(64)
const json=x=>new Response(JSON.stringify(x),{status:200,headers:{'content-type':'application/json'}})

test('package.json remains the authoritative source for stable or dev release version',()=>{
 const p=JSON.parse(read('package.json')), lock=JSON.parse(read('package-lock.json'))
 assert.match(p.version,/^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-(?:dev|rc)\.[1-9]\d*)?$/)
 assert.equal(lock.version,p.version)
 assert.equal(lock.packages[''].version,p.version)
 assert.match(read('AGENTS.md'),/版本|开发基线|package\.json/)
 assert.match(read('index.js'),/version: myVersion\(\)/)
})

test('UI: single unified visual panel with FFmpeg and Whisper; comment memes belong to comment page',()=>{
 const html=read('lib/management-console.html'),js=read('lib/management-console.js')
 const vision=html.slice(html.indexOf('id="models-vision-settings"'),html.indexOf('id="panel-comments"'))
 assert.match(vision,/id="video-aux-dependencies"/)
 assert.match(vision,/id="vision-unified-probe-panel"/)
 assert.match(vision,/id="models-ffmpeg-install"/)
 assert.match(vision,/id="models-whisper-install"/)
 assert.doesNotMatch(vision,/id="models-comment-memes"/)
 const comments=html.slice(html.indexOf('<section id="panel-comments"'),html.indexOf('<section id="panel-meme"'))
 assert.match(comments,/id="models-comment-memes"/)
 assert.match(js,/models-memes-save/)
 assert.doesNotMatch(js,/local-vision\/start-ollama/)
 assert.doesNotMatch(html,/id="local-vision-start-ollama"/)
 assert.match(html,/id="local-vision-ensure"/)
 assert.match(js,/local-vision-install'\)\.hidden=Boolean\(model\?\.installed\)/)
 assert.match(js,/local-vision-cancel'\)\.hidden=!downloading/)
 assert.match(js,/\$\('local-vision-ensure'\)\.addEventListener\('click',\(\)=>run\(checkOllama\)\)/)
 assert.match(js,/await loadLocalVisionStatus\(\)\.catch/);assert.doesNotMatch(js,/\?checkOllama\(\):loadLocalVisionStatus/)
})

test('artificially interrupted Ollama service does not erase approval; restart restores same digest, never changed digest',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'fish-vision-approval-'))
 let online=true,digest=sha('a')
 const fetchImpl=async url=>{
   if(!online)throw Error('ECONNREFUSED')
   if(url.endsWith('/api/tags'))return json({models:[{name:'qwen3.5:4b',digest}]})
   if(url.endsWith('/api/chat'))return json({message:{content:'蓝色头发，白色裙子。'}})
   throw Error('unexpected request')
 }
 try{
   const first=createLocalVisionModelManager({fetchImpl,stateDir:dir})
   const result=await first.verifyId('qwen3.5-4b')
   await first.review('qwen3.5-4b',{reviewId:result.reviewId,accepted:true})
   assert.equal((await first.list()).models.find(x=>x.id==='qwen3.5-4b').verified,true)
   const receipt=readFileSync(join(dir,'local-vision-approvals.json'),'utf8')
   assert.doesNotMatch(receipt,/蓝色头发|白色裙子|base64|api.key/i)
   assert.match(receipt,/sha256:/)
   online=false
   assert.equal((await first.list()).running,false)
   online=true
   const restarted=createLocalVisionModelManager({fetchImpl,stateDir:dir})
   assert.equal((await restarted.list()).models.find(x=>x.id==='qwen3.5-4b').verified,true)
   assert.equal((await restarted.list()).models.find(x=>x.id==='qwen3.5-4b').verification.status,'approved')
   digest=sha('b')
   const altered=(await restarted.list()).models.find(x=>x.id==='qwen3.5-4b')
   assert.equal(altered.verified,false)
   const third=createLocalVisionModelManager({fetchImpl,stateDir:dir})
   assert.equal((await third.list()).models.find(x=>x.id==='qwen3.5-4b').verified,false)
   online=false;assert.equal((await third.list()).running,false)
   online=true;digest=sha('a');await third.list() // prior approval was already revoked when digest changed
 }finally{rmSync(dir,{recursive:true,force:true})}
})

test('native Ollama startup is owner-triggered and never invokes shell/PowerShell or downloads',async()=>{
 let active=false,launches=0
 const probe=async()=>({running:active})
 const noLaunch=await ensureOllamaService({platform:'linux',probe:async()=>({running:true}),spawn:()=>{throw Error('should not run')}})
 assert.equal(noLaunch.alreadyRunning,true)
 const started=await ensureOllamaService({platform:'linux',probe,waitFor:async()=>{active=true},executable:'ollama',spawn:(bin,args,options)=>{
   launches++;assert.equal(bin,'ollama');assert.deepEqual(args,['serve']);assert.equal(options.shell,false)
   assert.equal(options.detached,true)
   const ch=new EventEmitter();ch.unref=()=>{}
   queueMicrotask(()=>ch.emit('spawn'))
   return ch
 }})
 assert.equal(started.ok,true)
 assert.equal(launches,1)
 assert.notEqual(ollamaExecutable({platform:'darwin',exists:x=>x==='/Applications/Ollama.app/Contents/Resources/ollama'}),'powershell.exe')
})

test('cross-platform FFmpeg installer commands fixed, Linux without polkit explains manual setup',()=>{
 const mac=ffmpegInstallCommand({platform:'darwin',run:()=>({status:0}),exists:x=>x==='/opt/homebrew/bin/brew'})
 assert.deepEqual(mac.args,['install','ffmpeg'])
 const linux=ffmpegInstallCommand({platform:'linux',run:cmd=>({status:['pkexec','dnf'].includes(cmd)?0:1})})
 assert.deepEqual(linux.args,['dnf','install','-y','ffmpeg'])
 const fallback=ffmpegInstallCommand({platform:'linux',run:()=>({status:1})})
 assert.match(fallback.error,/pkexec/)
 assert.match(read('index.js'),/video-dependencies\/ffmpeg\/install/)
 assert.match(read('lib/management-console.html'),/40 MB～1 GB/)
})


test('Windows Ollama recovery uses official desktop app and does not start competing service',async()=>{
 const dual='TCP 127.0.0.1:11434 0.0.0.0:0 LISTENING 31712\nTCP [::]:11434 [::]:0 LISTENING 37652\nTCP 127.0.0.1:9893 0.0.0.0:0 LISTENING 5548\nTCP 127.0.0.1:11434 127.0.0.1:54321 ESTABLISHED 31712'
 assert.deepEqual(parseOllamaListeners(dual),[31712,37652])
 assert.deepEqual(parseOllamaListeners('TCP 127.0.0.1:11434 0.0.0.0:0 LISTENING 9\nTCP [::]:11434 [::]:0 LISTENING 9'),[9])
 const inspection=await inspectOllamaListeners({platform:'win32',run:async(cmd,args,opts)=>{assert.match(cmd,/netstat\.exe$/i);assert.deepEqual(args,['-ano']);assert.equal(opts.windowsHide,true);assert.equal(opts.shell,false);return {stdout:dual}}})
 assert.deepEqual(inspection.pids,[31712,37652])
 let online=false,calls=0
 const base={platform:'win32',probe:async()=>({running:online}),desktopExecutable:'official ollama app.exe',inspect:async()=>({available:true,pids:[]}),isBusy:async()=>false,waitFor:async()=>{online=true},spawn:(cmd,args,opts)=>{calls++;assert.equal(cmd,'official ollama app.exe');assert.deepEqual(args,[]);assert.equal(opts.windowsHide,true);assert.equal(opts.shell,false);const child=new EventEmitter();child.unref=()=>{};queueMicrotask(()=>child.emit('spawn'));return child}}
 assert.equal((await ensureOllamaService({...base,inspect:async()=>inspection})).code,'ollama-port-conflict')
 online=true;assert.equal((await ensureOllamaService({...base,inspect:async()=>inspection})).code,'ollama-port-conflict')
 assert.equal((await ensureOllamaService({...base,inspect:async()=>({available:true,pids:[9]})})).alreadyRunning,true)
 online=false
 for(const opt of [{isBusy:async()=>true},{inspect:async()=>({available:false,pids:[]})},{inspect:async()=>({available:true,pids:[9]})},{desktopExecutable:null}])assert.equal((await ensureOllamaService({...base,...opt})).ok,false)
 assert.equal(calls,0)
 const [a,b]=await Promise.all([ensureOllamaService(base),ensureOllamaService(base)])
 assert.equal(a.ok,true);assert.equal(b.ok,true);assert.equal(calls,1)
})
