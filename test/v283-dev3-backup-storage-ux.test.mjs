import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const source=name=>readFileSync(new URL('../'+name,import.meta.url),'utf8')
const ui=source('lib/management-console.js'),html=source('lib/management-console.html'),host=source('index.js')
test('V2 storage page uses accessible two-zone layout and a single large-data target',()=>{
 for(const id of ['storage-location-panel','storage-current-path','storage-large-v2-current','storage-large-v2-target','storage-large-v2-check','storage-large-v2-result','storage-large-v2-schedule'])assert.ok(html.includes(`id="${id}"`),id)
 assert.match(html,/核心运行区/);assert.match(html,/大型数据区/)
 assert.match(html,/@media\(max-width:760px\)/)
 assert.match(html,/aria-live="polite"/)
})
test('backup and restore remain available and separate from data migration',()=>{
 for(const id of ['backup-directory','backup-directory-save','backup-export','backup-recovery-tools','memory-backup-export','life-memory-health'])assert.ok(html.includes(`id="${id}"`),id)
 assert.match(ui,/const loadBackupDirectory=async/)
 assert.match(host,/\/api\/bili-duty\/data-backup\/export/)
})
test('V2 models can be tested without old-copy SHA/delete workflows',()=>{
 assert.match(ui,/requestStagedOperation\('\/storage\/verify-model-runtime','model'\)/)
 assert.match(ui,/request\('\/storage\/review-model-vision'/)
 assert.doesNotMatch(ui,/request\('\/storage\/(verify-retained-model|schedule-model-cleanup)'/)
 assert.doesNotMatch(html,/id="storage-retained-model-copy-check"/)
 assert.doesNotMatch(html,/id="storage-retained-model-cleanup"/)
})
test('legacy partition picker, undo, python migration and stale-copy cleanup no longer render',()=>{
 for(const word of ['storage-domain-list','storage-domain-help','storage-relocate','storage-life-verify-panel','storage-python-cache-check-panel','storage-archive-panel','storage-offline-steps'])
  assert.doesNotMatch(html,new RegExp(`id="${word}"`),word)
 assert.doesNotMatch(ui,/request\('\/storage\/(verify-life-memory|schedule-life-cleanup|schedule-external-life-cleanup)'/)
})


test('普通用户备份不暴露冷快照命令，npm 仅分发新维护入口',()=>{
 const section=html.slice(html.indexOf('<section id="panel-backup" hidden>'),html.indexOf('<section id="panel-home" hidden>'))
 assert.doesNotMatch(section,/plan-recovery|dev4-cold-state-backup|停机封存|分盘完整冷备份|cold-guide/)
 assert.doesNotMatch(ui,/cold-guide|plan-recovery/)
 const pkg=JSON.parse(source('package.json'));assert.ok(!pkg.files.includes('tools/dev4-cold-state-backup.mjs'));assert.ok(!pkg.files.includes('!lib/cold-state-snapshot.mjs'));assert.ok(pkg.files.includes('tools/cold-maintenance.mjs'))
 assert.match(html,/#fs-wizard-content #headless-model-sync-panel \.headless-provider-stack\{min-height:290px;max-height:720px;overflow:auto\}/)
})


test('dev.30 storage UI has no dedicated retired vision environment operation or API',()=>{
 assert.doesNotMatch(html,/id="storage-vision-env(?:ironments|-)/);assert.doesNotMatch(ui,/storage-vision-env|storage\/vision-environments/);assert.doesNotMatch(host,/storage\/vision-environments/)
 assert.match(html,/id="storage-retained-model-check"/);assert.match(html,/id="storage-large-v2-schedule"/)
})

test('actual staged model UI consumes real stream milestones, review, error and interruption without inventing completion',async()=>{
 const {runInNewContext}=await import('node:vm')
 const elements=new Map(),make=()=>({dataset:{},style:{},attrs:{},children:[],textContent:'',hidden:true,append(...x){this.children.push(...x)},replaceChildren(){this.children=[]},setAttribute(k,v){this.attrs[k]=v}})
 const $=id=>{if(!elements.has(id))elements.set(id,make());return elements.get(id)}
 const node=(tag,text='')=>Object.assign(make(),{textContent:text})
 let controller
 const ctx={$,node,AbortController,TextDecoder,setTimeout,clearTimeout,API:'/api/bili-duty',mobileViewOnly:false,
  fetch:async()=>new Response(new ReadableStream({start(c){controller=c}}),{headers:{'content-type':'application/x-ndjson'}})}
 const labels=ui.slice(ui.indexOf('  const modelCheckLabels='),ui.indexOf('  const renderModelChecks='))
 const code=ui.slice(ui.indexOf('  const backupStageNames='),ui.indexOf('  // Backup import/export stays entirely local.'))
 const request=runInNewContext(labels+code+'\nrequestStagedOperation',ctx)
 const panel=$('storage-model-check-stages'),head=()=>panel.children[0].children,track=()=>panel.children[1],rows=()=>panel.children[2].children
 const send=async e=>{controller.enqueue(new TextEncoder().encode(JSON.stringify(e)+'\n'));await new Promise(r=>setImmediate(r))}
 const pending=request('/storage/verify-model-runtime','model');await new Promise(r=>setImmediate(r))
 await send({type:'progress',stage:'visionCache',state:'active'});assert.equal(rows()[0].dataset.state,'active');assert.equal(head()[1].textContent,'0 / 5')
 await send({type:'progress',stage:'visionCache',state:'done'});await send({type:'progress',stage:'visionPipeline',state:'error'});assert.equal(head()[1].textContent,'2 / 5');assert.equal(track().attrs['aria-valuenow'],'2')
 await send({type:'progress',stage:'whisper',state:'skipped'});await send({type:'progress',stage:'embedding',state:'done'});await send({type:'progress',stage:'vision',state:'review'});
 await send({type:'result',data:{ok:true,ticket:'fixture',ready:false,review:{reviewId:'fixture'},checks:{visionCache:{ok:true},visionPipeline:{ok:false},whisper:{notApplicable:true,ok:true},embedding:{ok:true},vision:{pendingReview:true,ok:false}}}});controller.close();await pending
 assert.equal(head()[0].textContent,'模型实测结束 · 视觉待确认');assert.equal(head()[1].textContent,'5 / 5');assert.deepEqual(rows().map(x=>x.dataset.state),['done','error','skipped','done','review'])
 const interrupted=request('/storage/verify-model-runtime','model');const rejection=assert.rejects(interrupted,/连接中断/);await new Promise(r=>setImmediate(r));await send({type:'progress',stage:'visionCache',state:'active'});await send({type:'error',error:'连接中断'});controller.close();await rejection
 assert.equal(rows()[0].dataset.state,'interrupted');assert.match(rows()[0].children[1].textContent,/未取得结果/);assert.equal(head()[1].textContent,'0 / 5')
})

test('覆盖式灾难恢复：跨角色替换、保留归属和旧目录、失败后回滚',async()=>{
 const fs=await import('node:fs'),{tmpdir}=await import('node:os'),{join}=await import('node:path')
 const {createBackup,createLifeMemoryBackup,restoreLifeMemoryBackup}=await import('../lib/data-backup.mjs')
 const {inspectPortableDisaster,restorePortableDisaster}=await import('../lib/cold-state-snapshot.mjs')
 const tmp=fs.mkdtempSync(join(tmpdir(),'dsh-portable-overwrite-')),src=join(tmp,'source'),root=join(tmp,'target'),business=join(tmp,'business.json'),memory=join(tmp,'memory.json')
 const original='11111111-1111-4111-8111-111111111111',current='22222222-2222-4222-8222-222222222222',tag='a'.repeat(16)
 const put=(base,name,data)=>{const p=join(base,name);fs.mkdirSync(join(p,'..'),{recursive:true});fs.writeFileSync(p,typeof data==='string'?data:JSON.stringify(data))}
 try{
  put(src,'character-identity.json',{version:1,id:original,createdAt:1000});put(src,'account-binding.json',{version:1,characterId:original,accounts:[{uid:'123'}]});put(src,'accounts/123/life-account-scope.json',{version:1,uid:'123',tag});put(src,'duty.md','original duty')
  put(root,'character-identity.json',{version:1,id:current,createdAt:2000});put(root,'duty.md','current duty');put(root,'bili_credential.json','current credential')
  const b=createBackup({root:src,config:{masterEnabled:true,personaPrompt:'original persona'},sqlite:{}}),m=createLifeMemoryBackup(src)
  put(tmp,'business.json',b);put(tmp,'memory.json',m)
  assert.throws(()=>restoreLifeMemoryBackup(root,m),/角色|身份/)
  const args={root,snapshot:business,memory,stoppedConfirmed:true,confirm:'OVERWRITE_PORTABLE_DSH_STATE',checkStopped:()=>({ok:true})}
  const preview=inspectPortableDisaster(args);assert.equal(preview.currentCharacterId,current);assert.equal(preview.characterId,original);assert.deepEqual(preview.knownAccounts,['123'])
  assert.throws(()=>restorePortableDisaster({...args,progress:s=>{if(s==='verify-live')throw Error('injected')}}),/回退原资料/)
  assert.equal(JSON.parse(fs.readFileSync(join(root,'character-identity.json'))).id,current);assert.equal(fs.readFileSync(join(root,'duty.md'),'utf8'),'current duty')
  const result=restorePortableDisaster(args);assert.equal(result.ok,true);assert.equal(JSON.parse(fs.readFileSync(join(root,'character-identity.json'))).id,original);assert.equal(fs.readFileSync(join(root,'duty.md'),'utf8'),'original duty');assert.equal(JSON.parse(fs.readFileSync(join(root,'accounts/123/life-account-scope.json'))).tag,tag)
  assert.equal(JSON.parse(fs.readFileSync(join(root,'config.json'))).masterEnabled,false);assert.equal(fs.existsSync(join(root,'bili_credential.json')),false);assert.equal(fs.readFileSync(join(result.safeguardPaths[0],'duty.md'),'utf8'),'current duty')
 }finally{fs.rmSync(tmp,{recursive:true,force:true})}
})

test('离线覆盖预约必须确认预览版本，取消不修改角色，实际助手完成后持久回执',async()=>{
 const fs=await import('node:fs'),{tmpdir}=await import('node:os'),{join}=await import('node:path')
 const {createLifeMemoryBackup}=await import('../lib/data-backup.mjs')
 const {portableDisasterPreview,queuePortableDisaster,cancelPortableDisaster,runPortableDisasterJob,readPortableDisasterJob}=await import('../lib/portable-disaster-queue.mjs')
 const temp=fs.mkdtempSync(join(tmpdir(),'dsh-disaster-queue-')),src=join(temp,'old'),root=join(temp,'current'),a='11111111-1111-4111-8111-111111111111',b='22222222-2222-4222-8222-222222222222'
 try{
  for(const [path,id] of [[src,a],[root,b]]){fs.mkdirSync(path);fs.writeFileSync(join(path,'character-identity.json'),JSON.stringify({version:1,id,createdAt:1000}))}
  const memory=createLifeMemoryBackup(src),preview=portableDisasterPreview(root,null,memory)
  const args={root,memory,revision:preview.revision,confirmed:true,workerScript:'fake',parentPid:91231,spawnImpl:()=>({pid:43218,unref(){}})}
  assert.throws(()=>queuePortableDisaster({...args,confirmed:false}),/确认/)
  const queued=queuePortableDisaster(args);assert.equal(readPortableDisasterJob(root).status,'waiting');assert.equal(cancelPortableDisaster(root,queued.id).status,'cancelled');assert.equal(JSON.parse(fs.readFileSync(join(root,'character-identity.json'))).id,b)
  const next=queuePortableDisaster(args);const result=await runPortableDisasterJob({root,jobId:next.id,isAlive:()=>false,inspectProcesses:()=>({ok:true})});assert.equal(result.ok,true,JSON.stringify(result));assert.equal(readPortableDisasterJob(root).status,'completed');assert.equal(JSON.parse(fs.readFileSync(join(root,'character-identity.json'))).id,a)
 }finally{fs.rmSync(temp,{recursive:true,force:true})}
})
