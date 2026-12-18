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

test('portable overwrite retains runtime directory links without following or copying them, including rollback',async()=>{
 const fs=await import('node:fs'),{tmpdir}=await import('node:os'),{join}=await import('node:path')
 const {createLifeMemoryBackup}=await import('../lib/data-backup.mjs')
 const {restorePortableDisaster,createSplitColdSnapshot}=await import('../lib/cold-state-snapshot.mjs')
 const {coldRestoreFencePath}=await import('../lib/cold-restore-fence.mjs')
 const temp=fs.mkdtempSync(join(tmpdir(),'dsh-portable-links-')),src=join(temp,'old'),root=join(temp,'current'),external=join(temp,'runtime'),link=join(root,'.venv','Lib'),file=join(temp,'memory.json')
 const a='11111111-1111-4111-8111-111111111111',b='22222222-2222-4222-8222-222222222222'
 try{
  for(const [dir,id] of [[src,a],[root,b]]){fs.mkdirSync(dir);fs.writeFileSync(join(dir,'character-identity.json'),JSON.stringify({version:1,id,createdAt:1000}))}
  fs.mkdirSync(external);fs.writeFileSync(join(external,'do-not-copy.txt'),'outside');fs.mkdirSync(join(root,'.venv'))
  fs.symlinkSync(external,link,process.platform==='win32'?'junction':'dir')
  const originalLink=fs.readlinkSync(link)
  if(process.platform!=='win32')fs.symlinkSync('missing-file',join(root,'.venv','dangling'))
  fs.writeFileSync(file,JSON.stringify(createLifeMemoryBackup(src)))
  const args={root,memory:file,stoppedConfirmed:true,confirm:'OVERWRITE_PORTABLE_DSH_STATE',checkStopped:()=>({ok:true})}
  assert.throws(()=>createSplitColdSnapshot({root,destination:join(temp,'strict-snapshot'),stoppedConfirmed:true,checkStopped:()=>({ok:true})}),/链接/)
  assert.throws(()=>restorePortableDisaster({...args,progress:stage=>{if(stage==='verify-live')throw Error('after rename')}}),/已回退原资料/)
  assert.equal(fs.readlinkSync(link),originalLink);assert.equal(JSON.parse(fs.readFileSync(join(root,'character-identity.json'))).id,b);assert.equal(fs.existsSync(coldRestoreFencePath(root)),false)
  const phases=[],result=restorePortableDisaster({...args,progress:phase=>phases.push(phase)})
  assert.equal(result.ok,true);assert.deepEqual(phases,['validate','inventory','stage','verify','switch','switch','verify-live','done'])
  assert.equal(JSON.parse(fs.readFileSync(join(root,'character-identity.json'))).id,a);assert.equal(fs.existsSync(join(root,'.venv')),true)
  assert.equal(fs.readlinkSync(join(root,'.venv','Lib')),originalLink);assert.equal(fs.existsSync(join(result.safeguardPaths[0],'.venv')),false);assert.equal(fs.readFileSync(join(external,'do-not-copy.txt'),'utf8'),'outside')
  if(process.platform!=='win32')assert.equal(fs.readlinkSync(join(root,'.venv','dangling')),'missing-file')
 }finally{fs.rmSync(temp,{recursive:true,force:true})}
})

test('restore maintenance stages distinguish actual phase, failure, unknown and completed',async()=>{
 const {restoreMaintenanceStages}=await import('../lib/storage-migration-maintenance.mjs')
 const states=row=>restoreMaintenanceStages(row).map(x=>x.state)
 assert.deepEqual(states({status:'waiting',phase:'wait-exit'}),['active','pending','pending','pending','pending','pending','pending'])
 assert.deepEqual(states({status:'running',phase:'inventory'}),['done','done','active','pending','pending','pending','pending'])
 assert.deepEqual(states({status:'failed',phase:'inventory'}),['done','done','failed','skipped','skipped','skipped','skipped'])
 assert.deepEqual(states({status:'cancelled',phase:'wait-exit'}),['cancelled','skipped','skipped','skipped','skipped','skipped','skipped'])
 assert.ok(states({status:'completed',phase:'done'}).every(x=>x==='done'))
 assert.ok(restoreMaintenanceStages({status:'running',phase:'switch'},{uncertain:true}).every(x=>x.state==='unknown'))
 assert.equal(restoreMaintenanceStages({scope:'memory',status:'running',phase:'stage'}).length,6)
 assert.match(source('client.js'),/maintenance.stages.map/);assert.match(source('lib/migration-wait.js'),/row.stages/)
})

test('production wait script and native maintenance branch render the same real stage states',async()=>{
 const {runInNewContext}=await import('node:vm'),{restoreMaintenanceStages}=await import('../lib/storage-migration-maintenance.mjs')
 const nodes=new Map(),element=()=>({dataset:{},children:[],textContent:'',hidden:false,disabled:false,append(...x){this.children.push(...x)},replaceChildren(){this.children=[]},addEventListener(name,fn){this[name]=fn}})
 const $=id=>{if(!nodes.has(id))nodes.set(id,element());return nodes.get(id)}
 const job=(status,phase)=>({ok:true,kind:'restore',scope:'disaster',id:'fixture',status,phase,canCancel:status==='waiting'||status==='running'&&['validate','inventory','stage','verify'].includes(phase),cancelRequested:false,stages:restoreMaintenanceStages({status,phase})})
 let row=job('running','stage'),tick,posted=false
 runInNewContext(source('lib/migration-wait.js'),{document:{getElementById:$,createElement:element},fetch:async(url,options)=>{
  if(options?.method==='POST'){posted=true;assert.equal(JSON.parse(options.body).jobId,'fixture');row=job('cancelled','wait-exit');return {ok:true,json:async()=>({ok:true})}}
  return {ok:true,json:async()=>row}
 },setInterval:fn=>{tick=fn},confirm:()=>true,Date})
 await new Promise(resolve=>setImmediate(resolve))
 assert.equal($('restore-stages').children.length,7);assert.equal($('restore-stages').children[3].children[1].textContent,'执行中');assert.equal($('cancel').disabled,false);assert.equal($('cancel').textContent,'后悔 · 停止恢复')
 await $('cancel').click();assert.equal(posted,true);assert.match($('heading').textContent,/预约已取消/)
 row=job('failed','inventory');row.reason='测试失败路径';await tick();assert.equal($('restore-stages').children[2].children[1].textContent,'未通过');assert.equal($('restore-stages').children[3].children[1].textContent,'未执行');assert.match($('detail').textContent,/测试失败路径/);assert.equal($('spinner').hidden,true)
 row=job('failed','switch');row.reason='EPERM rename';await tick();assert.equal($('restore-stages').children[5].children[1].textContent,'未通过');assert.equal($('restore-stages').children[6].children[1].textContent,'未执行')
 row=job('running','switch');await tick();assert.equal($('cancel').disabled,true)
 row=job('waiting','wait-exit');await tick();assert.equal($('cancel').disabled,false);await $('cancel').click();assert.equal(posted,true);assert.match($('heading').textContent,/预约已取消/)
 row=job('completed','done');await tick();assert.ok($('restore-stages').children.every(x=>x.dataset.state==='done'))
 const client=source('client.js'),branch=client.slice(client.indexOf('      if (maintenance && !cfg) {'),client.indexOf('      if (!cfg) {',client.indexOf('      if (maintenance && !cfg) {')))
 const h=(type,props,...children)=>({type,props,children}),render=maintenance=>runInNewContext('(function(){'+branch+'})()',{maintenance,cfg:null,h,busy:'',API:'/api/bili-duty',DeveloperAnnouncements:()=>null,announcementPageRef:{current:null}})
 const flatten=node=>node==null?'':typeof node==='object'?node.children.map(flatten).join(' '):String(node)
 const running=flatten(render(job('running','stage')));assert.match(running,/正在恢复肥鱼资料/);assert.match(running,/构建恢复临时目录 执行中/)
 const failed=flatten(render({...job('failed','inventory'),reason:'测试失败路径'}));assert.match(failed,/核验待保留原资料 未通过/);assert.match(failed,/测试失败路径/)
})

test('离线覆盖预约必须确认预览版本，取消不修改角色，实际助手完成后持久回执',async()=>{
 const fs=await import('node:fs'),{tmpdir}=await import('node:os'),{join}=await import('node:path')
 const {createLifeMemoryBackup}=await import('../lib/data-backup.mjs')
 const {portableDisasterPreview,queuePortableDisaster,cancelPortableDisaster,runPortableDisasterJob,readPortableDisasterJob,acknowledgePortableDisaster}=await import('../lib/portable-disaster-queue.mjs')
 const temp=fs.mkdtempSync(join(tmpdir(),'dsh-disaster-queue-')),src=join(temp,'old'),root=join(temp,'current'),a='11111111-1111-4111-8111-111111111111',b='22222222-2222-4222-8222-222222222222'
 try{
  for(const [path,id] of [[src,a],[root,b]]){fs.mkdirSync(path);fs.writeFileSync(join(path,'character-identity.json'),JSON.stringify({version:1,id,createdAt:1000}))}
  const memory=createLifeMemoryBackup(src),preview=portableDisasterPreview(root,null,memory)
  const args={root,memory,revision:preview.revision,confirmed:true,workerScript:'fake',parentPid:91231,spawnImpl:()=>({pid:43218,unref(){}})}
  assert.throws(()=>queuePortableDisaster({...args,confirmed:false}),/确认/)
  const queued=queuePortableDisaster(args);assert.equal(readPortableDisasterJob(root).status,'waiting');assert.throws(()=>acknowledgePortableDisaster(root,queued.id),/仍在执行/);assert.equal(cancelPortableDisaster(root,queued.id).status,'cancelled');acknowledgePortableDisaster(root,queued.id);assert.ok(readPortableDisasterJob(root).acknowledgedAt);assert.equal(JSON.parse(fs.readFileSync(join(root,'character-identity.json'))).id,b)
  const next=queuePortableDisaster(args);const result=await runPortableDisasterJob({root,jobId:next.id,isAlive:()=>false,inspectProcesses:()=>({ok:true})});assert.equal(result.ok,true,JSON.stringify(result));assert.equal(readPortableDisasterJob(root).status,'completed');assert.throws(()=>acknowledgePortableDisaster(root,next.id),/核验/);acknowledgePortableDisaster(root,next.id,{verified:true});assert.ok(readPortableDisasterJob(root).acknowledgedAt);assert.equal(JSON.parse(fs.readFileSync(join(root,'character-identity.json'))).id,a)
 }finally{fs.rmSync(temp,{recursive:true,force:true})}
})

test('same-character rollback replaces changed and new memories, retains unrelated settings and old original on failure',async()=>{
 const fs=await import('node:fs'),{tmpdir}=await import('node:os'),{join}=await import('node:path')
 const {createLifeMemoryBackup}=await import('../lib/data-backup.mjs')
 const {restorePortableMemoryRollback}=await import('../lib/cold-state-snapshot.mjs')
 const {createMainSessionRecovery,MAIN_SESSION_RECOVERY_FILE}=await import('../lib/main-session-recovery.mjs')
 const {portableDisasterPreview,queuePortableDisaster,runPortableDisasterJob,readPortableDisasterJob}=await import('../lib/portable-disaster-queue.mjs')
 const {queueDomainMigration}=await import('../lib/storage-migration-queue.mjs')
 const tmp=fs.mkdtempSync(join(tmpdir(),'dsh-memory-revert-')),root=join(tmp,'live'),file=join(tmp,'backup.json'),id='11111111-1111-4111-8111-111111111111'
 const put=(name,value)=>{const p=join(root,name);fs.mkdirSync(join(p,'..'),{recursive:true});fs.writeFileSync(p,typeof value==='string'?value:JSON.stringify(value))}
 const ep=(text,extra=false)=>({version:1,episodes:[{id:'ep-demo',kind:'watch',stage:'clear',text,at:1772450000000},...(extra?[{id:'ep-new',kind:'watch',stage:'clear',text:'wrong new',at:1772450001000}]:[])],archiveKeys:[],updatedAt:1772450001000})
 try{
  put('character-identity.json',{version:1,id,createdAt:1000});put('life-memory/episodic.json',ep('correct'));const backup=createLifeMemoryBackup(root);fs.writeFileSync(file,JSON.stringify(backup))
  put('life-memory/episodic.json',ep('incorrect',true));put('life-memory/archive/2026-11.jsonl',JSON.stringify({version:1,id:'new-event',event:{kind:'watch',text:'wrong'}})+'\n');put('embedding-memory-index/manifest.json','stale index');put('config.json',{masterEnabled:false,personaPrompt:'current settings'});put('duty.md','keep business');put('accounts/123/receipt.json','keep receipt');
  const recovery=createMainSessionRecovery({dataDir:root}),key={policy:'a'.repeat(64),scope:'b'.repeat(64)};recovery.bind(key,6)
  const args={root,memory:file,stoppedConfirmed:true,confirm:'OVERWRITE_PORTABLE_DSH_STATE',checkStopped:()=>({ok:true})}
  assert.throws(()=>restorePortableMemoryRollback({...args,progress:s=>{if(s==='verify-live')throw Error('injected')}}),/已恢复原资料/)
  assert.equal(JSON.parse(fs.readFileSync(join(root,'life-memory/episodic.json'))).episodes.length,2)
  const preview=portableDisasterPreview(root,null,backup,'memory'),queued=queuePortableDisaster({root,memory:backup,scope:'memory',revision:preview.revision,confirmed:true,workerScript:'fake',parentPid:91231,spawnImpl:()=>({pid:process.pid,unref(){}})})
  const waitingPage=fs.readFileSync(queued.offlineStatusPath,'utf8');assert.match(waitingPage,/人生记忆回退 · 已预约/);assert.match(waitingPage,/核验当前记忆原件/);assert.doesNotMatch(waitingPage,/灾难恢复 · 已预约/)
  assert.throws(()=>queueDomainMigration({root,domain:'large',target:join(tmp,'large'),workerScript:'fake',spawnImpl:()=>({pid:process.pid,unref(){}})}),/待执行恢复/)
  assert.throws(()=>queuePortableDisaster({root,memory:backup,scope:'memory',revision:preview.revision,confirmed:true,workerScript:'fake'}),/待执行灾难恢复/)
  const result=await runPortableDisasterJob({root,jobId:queued.id,isAlive:()=>false,inspectProcesses:()=>({ok:true})});assert.equal(result.ok,true,JSON.stringify(result));assert.equal(readPortableDisasterJob(root).status,'completed')
  const completedPage=fs.readFileSync(queued.offlineStatusPath,'utf8');assert.match(completedPage,/人生记忆回退 · 恢复完成/);assert.match(completedPage,/业务配置、存储路由和账号绑定保持不变/)
  assert.deepEqual(JSON.parse(fs.readFileSync(join(root,'life-memory/episodic.json'))).episodes,ep('correct').episodes)
  assert.equal(fs.existsSync(join(root,'embedding-memory-index/manifest.json')),false);assert.equal(fs.existsSync(join(root,'life-memory/archive/2026-11.jsonl')),false)
  assert.equal(fs.readFileSync(join(root,'duty.md'),'utf8'),'keep business');assert.equal(fs.readFileSync(join(root,'accounts/123/receipt.json'),'utf8'),'keep receipt');assert.equal(JSON.parse(fs.readFileSync(join(root,'config.json'))).personaPrompt,'current settings');assert.equal(JSON.parse(fs.readFileSync(join(root,'config.json'))).masterEnabled,false)
  assert.equal(JSON.parse(fs.readFileSync(join(result.safeguardPaths[0],'life-memory/episodic.json'))).episodes.length,2)
  assert.equal(JSON.parse(fs.readFileSync(join(root,MAIN_SESSION_RECOVERY_FILE))).scope,null);assert.equal(recovery.bind(key,12).floor,12)
 }finally{fs.rmSync(tmp,{recursive:true,force:true})}
})

test('new host recovery maintenance lease, cross-job exclusion and owner cancellation use the production route',async()=>{
 const fs=await import('node:fs'),{tmpdir}=await import('node:os'),{join}=await import('node:path'),{Readable}=await import('node:stream'),{fileURLToPath}=await import('node:url')
 const {createLifeMemoryBackup}=await import('../lib/data-backup.mjs')
 const {portableDisasterPreview,queuePortableDisaster,readDisasterMaintenancePid,readPortableDisasterJob,cancelPortableDisaster}=await import('../lib/portable-disaster-queue.mjs')
 const {queueDomainMigration,requestMigrationCancellation,readMigrationJob}=await import('../lib/storage-migration-queue.mjs')
 const {apply}=await import('../index.js')
 const tmp=fs.mkdtempSync(join(tmpdir(),'dsh-recovery-maintenance-')),root=join(tmp,'live'),id='11111111-1111-4111-8111-111111111111',disposers=[]
 try{
  fs.mkdirSync(root);fs.writeFileSync(join(root,'character-identity.json'),JSON.stringify({version:1,id,createdAt:1000}));const memory=createLifeMemoryBackup(root),preview=portableDisasterPreview(root,null,memory),args={root,memory,revision:preview.revision,confirmed:true,workerScript:'fake',parentPid:91231,spawnImpl:()=>({pid:process.pid,unref(){}})}
  const queued=queuePortableDisaster(args);let handler;const ctx={get(name){if(name==='dshHomePath')return ()=>root},webServer:{register(s){handler=s.handler;return ()=>{}}},effect(fn){disposers.push(fn())}}
  apply(ctx,{});assert.equal(typeof handler,'function')
  assert.equal(readDisasterMaintenancePid(root,queued.id),process.pid);assert.equal(readDisasterMaintenancePid(root,queued.id,{now:Date.now()+30000}),null)
  const base={socket:{remoteAddress:'127.0.0.1'},headers:{host:'localhost:3322','x-dafeiyu-management-intent':'1'}},peer={principal:{kind:'owner'}},res=()=>({status:0,body:'',writeHead(status){this.status=status},end(body){this.body=String(body)}})
  let out=res();await handler({...base,method:'GET',url:'/api/bili-duty/migration/status'},out,peer);assert.equal(out.status,200);assert.equal(JSON.parse(out.body).kind,'restore');assert.equal(JSON.parse(out.body).canCancel,true)
  out=res();await handler({...base,method:'GET',url:'/api/bili-duty/status'},out,peer);assert.equal(out.status,423)
  const req=Object.assign(Readable.from([JSON.stringify({jobId:queued.id,confirm:true})]),base,{method:'POST',url:'/api/bili-duty/migration/cancel'});out=res();await handler(req,out,peer);assert.equal(out.status,202);assert.equal(readPortableDisasterJob(root).status,'cancelled')
  queueDomainMigration({root,domain:'large',target:join(tmp,'large'),workerScript:'fake',spawnImpl:()=>({pid:process.pid,unref(){}})});assert.throws(()=>queuePortableDisaster(args),/先结束数据迁移/);requestMigrationCancellation({root,jobId:readMigrationJob(root).id})
 }finally{for(const dispose of disposers.reverse())dispose?.();fs.rmSync(tmp,{recursive:true,force:true})}
})

test('restore and file-selection UI exposes pending cancel, shared styling and scoped rollback',()=>{
 assert.match(html,/input\[type="file"\]::file-selector-button/);assert.match(html,/class="model-import-row"><input id="embedding-import-file"/);assert.doesNotMatch(html,/魔搭下载/)
 assert.match(html,/#disaster-restore-dialog\{width:min\(760px/);assert.match(html,/#disaster-source-form>label:not\(\.disaster-confirm-row\)/);assert.match(html,/class="disaster-confirm-row"/)
 assert.match(source('lib/management-console.js'),/job\.canCancel===true/);assert.match(source('lib/management-console.js'),/后悔 · 停止恢复/)
 assert.match(html,/后悔 · 取消预约/);assert.match(html,/id="restore-reservation-banner"/);assert.match(ui,/const payload=\{\.\.\.disasterBasePayload\(source\),scope:'memory'\}/);assert.match(ui,/request\('\/disaster-restore\/schedule',\{\.\.\.payload,revision:preview.revision,confirmed:true,clearMissingLongTerm:preview.clearMissingLongTerm===true\}\)/);assert.match(ui,/master.disabled=state.disasterPending===true/)
 assert.match(host,/portableDisasterNeedsMaintenance\(bootRoot\).*registerMigrationMaintenance/);assert.match(source('lib/migration-wait.js'),/row.kind==='restore'/);assert.match(source('client.js'),/disabled: st\?\.disasterPending===true/)
})

test('scoped rollback leaves external runtime junctions untouched and survives a killed writer after switching',async()=>{
 const fs=await import('node:fs'),{tmpdir}=await import('node:os'),{join}=await import('node:path'),{spawnSync}=await import('node:child_process')
 const {createLifeMemoryBackup}=await import('../lib/data-backup.mjs')
 const {restorePortableMemoryRollback,rollbackSplitColdRestore}=await import('../lib/cold-state-snapshot.mjs')
 const {coldRestoreFencePath,assertColdRestoreClear}=await import('../lib/cold-restore-fence.mjs')
 const {migrateDomainOffline,storageDataPath}=await import('../lib/storage-layout.mjs')
 const tmp=fs.mkdtempSync(join(tmpdir(),'dsh-memory-scope-')),root=join(tmp,'live'),file=join(tmp,'backup.json'),outside=join(tmp,'runtime'),id='11111111-1111-4111-8111-111111111111'
 const put=(p,v)=>{fs.mkdirSync(join(p,'..'),{recursive:true});fs.writeFileSync(p,typeof v==='string'?v:JSON.stringify(v))}
 const ep=text=>({version:1,episodes:[{id:'ep-demo',kind:'watch',stage:'clear',text,at:1772450000000}],archiveKeys:[],updatedAt:1772450000000})
 try{
  put(join(root,'character-identity.json'),{version:1,id,createdAt:1000});put(join(root,'life-memory/episodic.json'),ep('before'));put(join(root,'config.json'),{masterEnabled:false,personaPrompt:'keep'})
  put(join(outside,'python.exe'),'external runtime');fs.symlinkSync(outside,join(root,'uv-python'),process.platform==='win32'?'junction':'dir')
  const model=join(root,'embedding-runtime','large.gguf');put(model,'large model');const modelBefore=fs.statSync(model)
  const rootBefore=fs.statSync(root),linkBefore=fs.readlinkSync(join(root,'uv-python'))
  // The historic V1 memory topology remains supported; the legacy local copy is not modified.
  migrateDomainOffline({root,domain:'memory',target:join(tmp,'memory'),confirmedStopped:true})
  const memPath=storageDataPath(root,'life-memory','episodic.json');fs.writeFileSync(file,JSON.stringify(createLifeMemoryBackup(root)));put(memPath,ep('wrong new'))
  const args={root,memory:file,stoppedConfirmed:true,confirm:'OVERWRITE_PORTABLE_DSH_STATE'}
  const moduleUrl=new URL('../lib/cold-state-snapshot.mjs',import.meta.url).href
  const run=spawnSync(process.execPath,['--input-type=module','-e',`import {restorePortableMemoryRollback} from ${JSON.stringify(moduleUrl)};restorePortableMemoryRollback({...${JSON.stringify(args)},checkStopped:()=>({ok:true}),progress:s=>{if(s==='verify-live')process.exit(91)}})`],{encoding:'utf8'})
  assert.equal(run.status,91,run.stderr);assert.ok(fs.existsSync(coldRestoreFencePath(root)));assert.throws(()=>assertColdRestoreClear(root),/尚未结算/)
  assert.equal(JSON.parse(fs.readFileSync(memPath)).episodes[0].text,'before')
  const undone=rollbackSplitColdRestore({root,stoppedConfirmed:true,confirm:'ROLLBACK_FULL_DSH_STATE',checkStopped:()=>({ok:true})});assert.equal(undone.rolledBack,true)
  assert.equal(JSON.parse(fs.readFileSync(memPath)).episodes[0].text,'wrong new');assert.equal(fs.existsSync(coldRestoreFencePath(root)),false)
  const result=restorePortableMemoryRollback({...args,checkStopped:()=>({ok:true})});assert.equal(result.ok,true)
  assert.equal(JSON.parse(fs.readFileSync(memPath)).episodes[0].text,'before');assert.equal(fs.readlinkSync(join(root,'uv-python')),linkBefore);assert.equal(fs.readFileSync(join(outside,'python.exe'),'utf8'),'external runtime')
  assert.equal(fs.statSync(root).ino,rootBefore.ino);assert.equal(fs.statSync(model).ino,modelBefore.ino);assert.equal(fs.readFileSync(model,'utf8'),'large model')
  assert.equal(JSON.parse(fs.readFileSync(join(result.safeguardPaths[1],'life-memory/episodic.json'))).episodes[0].text,'wrong new')
  assert.equal(fs.existsSync(join(result.safeguardPaths[0],'embedding-runtime')),false)
 }finally{fs.rmSync(tmp,{recursive:true,force:true})}
})

test('portable disaster reconnects scoped watch receipts and negative action ledger, never restores selection grants or todo queue',async t=>{
 const fs=await import('node:fs'),{tmpdir}=await import('node:os'),{join}=await import('node:path'),{DatabaseSync}=await import('node:sqlite'),{spawnSync}=await import('node:child_process'),{fileURLToPath}=await import('node:url')
 const {createBackup,createLifeMemoryBackup}=await import('../lib/data-backup.mjs')
 const {restorePortableDisaster}=await import('../lib/cold-state-snapshot.mjs')
 const {createOwnerTodoEngine}=await import('../lib/owner-todos.mjs')
 const tmp=fs.mkdtempSync(join(tmpdir(),'dsh-portable-history-')),src=join(tmp,'source'),root=join(tmp,'target'),memoryOnly=join(tmp,'memory-only'),business=join(tmp,'business.json'),memory=join(tmp,'memory.json')
 const original='11111111-1111-4111-8111-111111111111',current='22222222-2222-4222-8222-222222222222',tag='a'.repeat(16),bv='BV1234567890',watch='b'.repeat(32),gallery='c'.repeat(32)
 const task='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',unknown='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
 const put=(base,name,data)=>{const p=join(base,name);fs.mkdirSync(join(p,'..'),{recursive:true});fs.writeFileSync(p,typeof data==='string'?data:JSON.stringify(data))}
 try{
  put(src,'character-identity.json',{version:1,id:original,createdAt:1000});put(src,'account-binding.json',{version:1,characterId:original,accounts:[{uid:'123'}]});put(src,'accounts/123/life-account-scope.json',{version:1,uid:'123',tag});
  for(const path of [root,memoryOnly])put(path,'character-identity.json',{version:1,id:current,createdAt:2000})
  put(src,'owner-todos.json',{version:1,items:[{id:task,type:'watch_video',bvid:bv,title:'old accepted task',accountUid:'123',ownerAuthorized:true,status:'running',createdAt:10,sourceKey:'old'},{id:unknown,type:'watch_video',bvid:bv,title:'unknown',accountUid:'999',ownerAuthorized:false,status:'open',createdAt:11}]})
  const path=join(src,'video-actions.sqlite3'),db=new DatabaseSync(path)
  db.exec(`CREATE TABLE actions(uid TEXT,bvid TEXT,kind TEXT,day TEXT,status TEXT,detail TEXT);
    CREATE TABLE selected_videos(account TEXT,bvid TEXT,day TEXT,round_id TEXT,status TEXT,recorded_at_ms INTEGER);
    CREATE TABLE seen_observations(account TEXT,bvid TEXT,day TEXT,title TEXT,up TEXT,status TEXT);
    CREATE TABLE session_watch_receipts(account TEXT,observation_id TEXT,bvid TEXT,day TEXT,title TEXT,up TEXT,recorded_at_ms INTEGER,visual_gallery_id TEXT);
    CREATE TABLE created_folders(uid TEXT,title TEXT,fid INTEGER,day TEXT);
    CREATE TABLE video_comment_reviews(account TEXT,bvid TEXT,state TEXT,updated_at_ms INTEGER);
    CREATE TRIGGER old_trigger AFTER INSERT ON actions BEGIN DELETE FROM seen_observations; END;`)
  db.prepare('INSERT INTO actions VALUES(?,?,?,?,?,?)').run('123',bv,'like','2026-11-30','pending','unknown receipt')
  db.prepare('INSERT INTO actions VALUES(?,?,?,?,?,?)').run('999',bv,'like','2026-11-30','ok','other account')
  db.prepare('INSERT INTO selected_videos VALUES(?,?,?,?,?,?)').run('123',bv,'2026-11-30','old-round','挑中',1234)
  for(const uid of ['123','999']){
    db.prepare('INSERT INTO seen_observations VALUES(?,?,?,?,?,?)').run(uid,bv,'2026-11-30','old title','author','看过')
    db.prepare('INSERT INTO session_watch_receipts VALUES(?,?,?,?,?,?,?,?)').run(uid,watch,bv,'2026-11-30','old title','author',1234,gallery)
  }
  db.prepare('INSERT INTO created_folders VALUES(?,?,?,?)').run('123','old folder',42,'2026-11-30')
  db.prepare('INSERT INTO video_comment_reviews VALUES(?,?,?,?)').run('123',bv,'pending',1234);db.close()
  const raw=fs.readFileSync(path),b=createBackup({root:src,config:{},sqlite:{'video-actions.sqlite3':raw.toString('base64')}}),m=createLifeMemoryBackup(src)
  assert.equal(JSON.parse(m.files['session-watch-receipts-v1.json']).rows.length,1);assert.equal(JSON.parse(m.files['session-watch-receipts-v1.json']).rows[0].visual_gallery_id,gallery)
  assert.equal(Object.hasOwn(b.files,'session-watch-receipts-v1.json'),false)
  put(tmp,'business.json',b);put(tmp,'memory.json',m)
  const args={root,snapshot:business,memory,stoppedConfirmed:true,confirm:'OVERWRITE_PORTABLE_DSH_STATE',checkStopped:()=>({ok:true})}
  const tries=new Map(),waits=[];assert.throws(()=>restorePortableDisaster({...args,rollbackRetry:{platform:'win32',pause:ms=>waits.push(ms),rename:(from,to)=>{const count=(tries.get(from)||0)+1;tries.set(from,count);if(count===1)throw Object.assign(Error('EPERM fixture'),{code:'EPERM'});fs.renameSync(from,to)}},progress:s=>{if(s==='verify-live')throw Error('rollback fixture')}}),/回退原资料/);assert.deepEqual([...tries.values()],[2,2]);assert.deepEqual(waits,[500,500])
  assert.equal(JSON.parse(fs.readFileSync(join(root,'character-identity.json'))).id,current)
  const result=restorePortableDisaster(args);assert.equal(result.activatedHistory.rows.actions,1);assert.equal(result.activatedHistory.watchHistory.inserted,0)
  assert.deepEqual(fs.readFileSync(join(root,'disaster-history/sqlite/video-actions.sqlite3')),raw)
  const live=new DatabaseSync(join(root,'video-actions.sqlite3'),{readOnly:true})
  try{
   assert.equal(live.prepare('SELECT count(*) n FROM selected_videos').get().n,0);assert.equal(live.prepare('SELECT count(*) n FROM created_folders').get().n,0)
   assert.equal(live.prepare('SELECT count(*) n FROM video_comment_reviews').get().n,0)
   assert.equal(live.prepare('SELECT count(*) n FROM sqlite_master WHERE type=\'trigger\'').get().n,0)
   assert.equal(live.prepare('SELECT status FROM actions').get().status,'pending');assert.equal(live.prepare('SELECT recorded_at_ms FROM seen_observations').get().recorded_at_ms,0)
   assert.equal(live.prepare('SELECT observation_kind FROM session_watch_receipts').get().observation_kind,'watch')
  }finally{live.close()}
  // Do not let a WindowsApps python alias (exit 9009) make the restore
  // regression fail on machines whose DSH-managed Python is intentionally
  // broken. Prefer an explicitly configured or activated Conda interpreter,
  // then probe ordinary launchers before deciding whether this subprocess
  // assertion can run. Node-side SQLite assertions above remain mandatory.
  const pythonCandidates=process.env.DSH_TEST_SKIP_PYTHON==='1'?[]:[
    ...(process.env.PYTHON?[[process.env.PYTHON,[]]]:[]),
    ...(process.env.CONDA_PREFIX?[[join(process.env.CONDA_PREFIX,process.platform==='win32'?'python.exe':'bin/python'),[]]]:[]),
    ...(process.platform==='win32'?[['python',[]],['py',['-3']],['python3',[]]]:[['python3',[]],['python',[]]])
  ]
  let pythonRunner=null
  for(const [program,prefix] of pythonCandidates){
    const probe=spawnSync(program,[...prefix,'-c','import sqlite3,sys;print(sys.version_info.major)'],{encoding:'utf8',timeout:5000,windowsHide:true})
    if(probe.status===0&&probe.stdout?.trim()==='3'){pythonRunner={program,prefix};break}
  }
  if(pythonRunner){
    const reader=spawnSync(pythonRunner.program,[...pythonRunner.prefix,fileURLToPath(new URL('../lib/video-owned-ledger-read.py',import.meta.url)),root,'123','owner-watches'],{encoding:'utf8',timeout:5000,windowsHide:true})
    assert.equal(reader.status,0,reader.stderr||String(reader.error));const observed=JSON.parse(reader.stdout);assert.equal(observed.ok,true);assert.equal(observed.rows[0].picked,false);assert.equal(observed.ownerWatches[0].visualGalleryId,gallery)
  }else{
    t.diagnostic('未找到可启动的 Python 3，跳过本项跨语言子进程断言；上方 Node SQLite 恢复及账号隔离断言仍已执行。')
  }
  const todos=createOwnerTodoEngine({dataDir:root,getAccountUid:()=> '123'})
  assert.deepEqual(todos.list({includeClosed:true}),[]);assert.deepEqual(todos.context(),[]);assert.equal(todos.page({filter:'active'}).total,0)
  const page=todos.page({filter:'finished'});assert.equal(page.total,1);assert.equal(page.items[0].status,'running');assert.equal(page.items[0].restoredHistory,true);assert.equal(page.items[0].ownerAuthorized,false)
  assert.equal(todos.begin(task).ok,false);assert.equal(todos.update(task,'reopen').ok,false);assert.equal(todos.finish(task,{ok:true}).ok,false);assert.equal(todos.recoverInterrupted().recovered,0)
  assert.equal(todos.add({type:'watch_video',bvid:bv,sourceKey:'old'}).created,true)
  const only=restorePortableDisaster({...args,root:memoryOnly,snapshot:undefined});assert.equal(only.activatedHistory.watchHistory.inserted,1)
  const onlyDb=new DatabaseSync(join(memoryOnly,'video-actions.sqlite3'),{readOnly:true});try{assert.equal(onlyDb.prepare('SELECT count(*) n FROM actions').get().n,0);assert.equal(onlyDb.prepare('SELECT count(*) n FROM session_watch_receipts').get().n,1)}finally{onlyDb.close()}
 }finally{fs.rmSync(tmp,{recursive:true,force:true})}
})


test('running restore stops at the pre-switch checkpoint and retains original identity; final switch rejects stopping',async()=>{
 const fs=await import('node:fs'),{tmpdir}=await import('node:os'),{join}=await import('node:path')
 const {createLifeMemoryBackup}=await import('../lib/data-backup.mjs')
 const {portableDisasterPreview,queuePortableDisaster,cancelPortableDisaster,runPortableDisasterJob,readPortableDisasterJob}=await import('../lib/portable-disaster-queue.mjs')
 const {assertColdRestoreClear}=await import('../lib/cold-restore-fence.mjs')
 const temp=fs.mkdtempSync(join(tmpdir(),'dsh-restore-stop-')),src=join(temp,'source'),root=join(temp,'live'),a='11111111-1111-4111-8111-111111111111',b='22222222-2222-4222-8222-222222222222'
 try{
  for(const [dir,id] of [[src,a],[root,b]]){fs.mkdirSync(dir);fs.writeFileSync(join(dir,'character-identity.json'),JSON.stringify({version:1,id,createdAt:1000}))}
  fs.writeFileSync(join(root,'original.txt'),'original bytes')
  const memory=createLifeMemoryBackup(src),args={root,memory,revision:portableDisasterPreview(root,null,memory).revision,confirmed:true,workerScript:'fake',parentPid:91231,spawnImpl:()=>({pid:process.pid,unref(){}})}
  const first=queuePortableDisaster(args);let requested=false
  const stopped=await runPortableDisasterJob({root,jobId:first.id,isAlive:()=>false,inspectProcesses:()=>{
   const j=readPortableDisasterJob(root);if(!requested&&j.status==='running'&&j.phase==='verify'){requested=true;assert.equal(cancelPortableDisaster(root,j.id).requested,true)}return {ok:true}
  }})
  assert.equal(requested,true);assert.equal(stopped.cancelled,true);assert.equal(readPortableDisasterJob(root).status,'cancelled');assert.equal(fs.readFileSync(join(root,'original.txt'),'utf8'),'original bytes');assert.equal(JSON.parse(fs.readFileSync(join(root,'character-identity.json'))).id,b);assertColdRestoreClear(root)
  const next=queuePortableDisaster(args);let denied=false,reopened=false,waits=0
  const completed=await runPortableDisasterJob({root,jobId:next.id,isAlive:()=>false,pauseSync:ms=>{assert.equal(ms,2000);waits++;},inspectProcesses:()=>{
   const j=readPortableDisasterJob(root);if(j.phase==='verify'&&!reopened){reopened=true;return {ok:false,conflictProcesses:[{name:'DSH maintenance',pid:12345}]}}if(j.phase==='verify-live'){assert.throws(()=>cancelPortableDisaster(root,j.id),/最终切换/);denied=true}return {ok:true}
  }})
  assert.equal(denied,true);assert.equal(reopened,true);assert.equal(waits,1);assert.equal(completed.ok,true);assert.equal(readPortableDisasterJob(root).status,'completed');assert.equal(JSON.parse(fs.readFileSync(join(root,'character-identity.json'))).id,a)
 }finally{fs.rmSync(temp,{recursive:true,force:true})}
})

test('loopback stop remains responsive while the synchronous restore thread is inside a checkpoint',async()=>{
 const fs=await import('node:fs'),{tmpdir}=await import('node:os'),{join}=await import('node:path'),{spawnSync}=await import('node:child_process')
 const {createLifeMemoryBackup}=await import('../lib/data-backup.mjs')
 const {portableDisasterPreview,queuePortableDisaster,runPortableDisasterJob,readPortableDisasterJob}=await import('../lib/portable-disaster-queue.mjs')
 const {assertColdRestoreClear}=await import('../lib/cold-restore-fence.mjs')
 const temp=fs.mkdtempSync(join(tmpdir(),'dsh-restore-http-stop-')),src=join(temp,'source'),root=join(temp,'live'),a='11111111-1111-4111-8111-111111111111',b='22222222-2222-4222-8222-222222222222'
 try{
  for(const [dir,id] of [[src,a],[root,b]]){fs.mkdirSync(dir);fs.writeFileSync(join(dir,'character-identity.json'),JSON.stringify({version:1,id,createdAt:1000}))}
  fs.writeFileSync(join(root,'original.txt'),'original bytes')
  const memory=createLifeMemoryBackup(src),job=queuePortableDisaster({root,memory,revision:portableDisasterPreview(root,null,memory).revision,confirmed:true,workerScript:'fake',parentPid:91231,spawnImpl:()=>({pid:process.pid,unref(){}})})
  let requested=false
  const result=await runPortableDisasterJob({root,jobId:job.id,isAlive:()=>false,inspectProcesses:()=>{
   const current=readPortableDisasterJob(root)
   if(!requested&&current.phase==='verify'){
    requested=true
    const meta=JSON.parse(fs.readFileSync(root+'.portable-disaster-control.json','utf8')),origin='http://127.0.0.1:'+meta.port,base=origin+'/'+meta.nonce+'/'
    const script=`const [base,origin,id]=process.argv.slice(1);const page=await fetch(base);const html=await page.text();const boot=JSON.parse(html.split('window.__dshOfflineControl=')[1].split(';</script>')[0]);const state=await (await fetch(base+'status')).json();if(!state.canStop||state.phase!=='verify')throw Error('not stoppable');const response=await fetch(base+'stop',{method:'POST',headers:{origin,'content-type':'application/json','x-dsh-offline-control':boot.token},body:JSON.stringify({id})});const result=await response.json();if(!response.ok||!result.requested)throw Error(JSON.stringify(result));console.log('stop accepted')`
    const child=spawnSync(process.execPath,['--input-type=module','-e',script,base,origin,job.id],{encoding:'utf8',timeout:7000,windowsHide:true})
    assert.equal(child.status,0,String(child.error||child.stderr));assert.match(child.stdout,/stop accepted/)
   }
   return {ok:true}
  }})
  assert.equal(requested,true);assert.equal(result.cancelled,true);assert.equal(readPortableDisasterJob(root).status,'cancelled');assertColdRestoreClear(root)
  assert.equal(fs.readFileSync(join(root,'original.txt'),'utf8'),'original bytes');assert.equal(JSON.parse(fs.readFileSync(join(root,'character-identity.json'))).id,b)
 }finally{fs.rmSync(temp,{recursive:true,force:true})}
})

test('dead restore worker with an unresolved cold fence settles failed while maintenance remains available',async()=>{
 const fs=await import('node:fs'),{tmpdir}=await import('node:os'),{join}=await import('node:path')
 const {reconcilePortableDisasterJob,portableDisasterNeedsMaintenance}=await import('../lib/portable-disaster-queue.mjs')
 const {coldRestoreFencePath,assertColdRestoreClear}=await import('../lib/cold-restore-fence.mjs')
 const {migrationMaintenanceView}=await import('../lib/storage-migration-maintenance.mjs')
 const temp=fs.mkdtempSync(join(tmpdir(),'dsh-restore-fence-')),root=join(temp,'live'),id='11111111-1111-4111-8111-111111111111'
 try{
  fs.mkdirSync(root);fs.writeFileSync(root+'.portable-disaster-request.json',JSON.stringify({version:1,id,currentCharacterId:id,parentPid:91231,workerPid:91232,status:'running',phase:'switch'}));fs.writeFileSync(coldRestoreFencePath(root),'{}')
  assert.equal(reconcilePortableDisasterJob(root,{isAlive:()=>false}).status,'failed');assert.equal(portableDisasterNeedsMaintenance(root),true)
  const view=migrationMaintenanceView(root,{disaster:true});assert.equal(view.status,'failed');assert.equal(view.recoveryUncertain,true);assert.equal(view.canCancel,false);assert.throws(()=>assertColdRestoreClear(root),/尚未结算/)
 }finally{fs.rmSync(temp,{recursive:true,force:true})}
})

test('offline disaster worker starts outside the live data root to avoid Windows CWD rename EPERM',async()=>{
 const fs=await import('node:fs'),{tmpdir}=await import('node:os'),{join,dirname}=await import('node:path')
 const {createLifeMemoryBackup}=await import('../lib/data-backup.mjs')
 const {portableDisasterPreview,queuePortableDisaster}=await import('../lib/portable-disaster-queue.mjs')
 const temp=fs.mkdtempSync(join(tmpdir(),'dsh-restore-worker-cwd-')),root=join(temp,'live'),id='11111111-1111-4111-8111-111111111111'
 try{
  fs.mkdirSync(root);fs.writeFileSync(join(root,'character-identity.json'),JSON.stringify({version:1,id,createdAt:1000}))
  const memory=createLifeMemoryBackup(root),preview=portableDisasterPreview(root,null,memory);let options
  queuePortableDisaster({root,memory,revision:preview.revision,confirmed:true,workerScript:'fake',parentPid:91231,spawnImpl:(_command,_args,opts)=>{options=opts;return {pid:91232,on(){},unref(){}}}})
  assert.equal(options.cwd,dirname(root));assert.notEqual(options.cwd,root)
 }finally{fs.rmSync(temp,{recursive:true,force:true})}
})


test('portable disaster refuses an offline worker whose CWD is inside the directory being replaced',async()=>{
 const fs=await import('node:fs'),{tmpdir}=await import('node:os'),{join}=await import('node:path')
 const {createLifeMemoryBackup}=await import('../lib/data-backup.mjs')
 const {restorePortableDisaster}=await import('../lib/cold-state-snapshot.mjs')
 const temp=fs.mkdtempSync(join(tmpdir(),'dsh-restore-cwd-guard-')),root=join(temp,'live'),id='11111111-1111-4111-8111-111111111111',original=process.cwd()
 try{
  fs.mkdirSync(root);fs.writeFileSync(join(root,'character-identity.json'),JSON.stringify({version:1,id,createdAt:1000}))
  const memory=createLifeMemoryBackup(root)
  process.chdir(root)
  assert.throws(()=>restorePortableDisaster({root,memory,stoppedConfirmed:true,confirm:'OVERWRITE_PORTABLE_DSH_STATE',checkStopped:()=>({ok:true})}),/工作目录位于待替换资料目录内/)
  assert.equal(fs.existsSync(join(root,'character-identity.json')),true)
  assert.equal(fs.existsSync(root+'.cold-restore-pending-v1.json'),false)
 }finally{process.chdir(original);fs.rmSync(temp,{recursive:true,force:true})}
})

test('覆盖恢复保留本机安装，凭据仅待在线确认，原资料回退完整',async()=>{
 const fs=await import('node:fs'),{tmpdir}=await import('node:os'),{join}=await import('node:path')
 const {createLifeMemoryBackup}=await import('../lib/data-backup.mjs')
 const {restorePortableDisaster}=await import('../lib/cold-state-snapshot.mjs')
 const {createAccountBinding}=await import('../lib/account-binding.mjs')
 const tmp=fs.mkdtempSync(join(tmpdir(),'dsh-local-install-')),src=join(tmp,'source'),root=join(tmp,'target'),memory=join(tmp,'memory.json')
 const put=(base,name,data)=>{const p=join(base,name);fs.mkdirSync(join(p,'..'),{recursive:true});fs.writeFileSync(p,typeof data==='string'?data:JSON.stringify(data))}
 const python=process.platform==='win32'?'.venv/Scripts/python.exe':'.venv/bin/python'
 const local=[python,'.venv/fixture/bilibili_api/__init__.py','.venv-asr/fixture','.vision-venv/fixture','uv-python/fixture','uv-tools/fixture','embedding-runtime/embedding-model/model.gguf','embedding-runtime/vision-models/model.gguf','.hf-cache/fixture']
 const cred={dedeuserid:'12345',sessdata:'fixture-session',bili_jct:'fixture-csrf',buvid3:'fixture'}
 const make=(dir,verifier=async c=>({uid:c.dedeuserid,username:'fixture'}))=>createAccountBinding({dataDir:dir,verifier})
 try{
  fs.mkdirSync(src);fs.mkdirSync(root);const old=make(src).characterId()
  put(root,'bili_credential.json',cred);const current=make(root).characterId();assert.notEqual(current,old)
  for(const name of local)put(root,name,'local:'+name)
  put(root,'config.json',{pythonPath:join(root,python),visionPythonPath:join(root,'.vision-venv',process.platform==='win32'?'Scripts/python.exe':'bin/python'),asrModelPath:'D:/existing-whisper',backupDirectory:'D:/DafeiyuBackups',masterEnabled:true})
  put(root,'storage-layout-v1.json',{version:1,domains:{}})
  put(root,'accounts/12345/runtime/old-task.json','not imported')
  put(tmp,'memory.json',createLifeMemoryBackup(src))
  const args={root,memory,stoppedConfirmed:true,confirm:'OVERWRITE_PORTABLE_DSH_STATE',checkStopped:()=>({ok:true})}
  assert.throws(()=>restorePortableDisaster({...args,progress:stage=>{if(stage==='verify-live')throw Error('fixture failure')}}),/已回退原资料/)
  assert.equal(make(root).characterId(),current);assert.equal(make(root).status().reason,'ready')
  for(const name of local)assert.equal(fs.readFileSync(join(root,name),'utf8'),'local:'+name)
  const result=restorePortableDisaster(args);assert.equal(result.ok,true);assert.equal(result.localLoginStaged,true);assert.equal(result.localInstallation.retained.length,7)
  assert.equal(make(root).characterId(),old);assert.equal(fs.existsSync(join(root,'bili_credential.json')),false)
  assert.equal(fs.existsSync(join(root,'accounts/12345/runtime/old-task.json')),false)
  for(const name of local){assert.equal(fs.readFileSync(join(root,name),'utf8'),'local:'+name);assert.equal(fs.existsSync(join(result.safeguardPaths[0],name)),false)}
  const restoredConfig=JSON.parse(fs.readFileSync(join(root,'config.json')))
  assert.equal(restoredConfig.pythonPath,join(root,python));assert.equal(restoredConfig.visionPythonPath,join(root,'.vision-venv',process.platform==='win32'?'Scripts/python.exe':'bin/python'))
  assert.equal(restoredConfig.asrModelPath,'D:/existing-whisper');assert.equal(restoredConfig.backupDirectory,'D:/DafeiyuBackups')
  assert.equal(fs.readFileSync(join(root,'storage-layout-v1.json'),'utf8'),JSON.stringify({version:1,domains:{}}))
  assert.equal(result.safeguardExcludesLocalRuntime,true);assert.equal(result.localInstallation.strategy,'preserved-in-place')
  const wrong=make(root,async()=>({uid:'99999'}));assert.equal(wrong.status().reason,'login-staged');await assert.rejects(()=>wrong.activate({expectedUid:'12345'}),/在线登录身份/)
  assert.equal(fs.existsSync(join(root,'bili_credential.json')),false)
  const account=make(root);await account.activate({expectedUid:'12345'});assert.equal(account.status().restartRequired,true)
  const restarted=make(root);restarted.acknowledgeRestart();assert.equal(restarted.status().reason,'restore-review-required');assert.equal(restarted.status().blocked,true)
  restarted.resume({expectedUid:'12345'});assert.equal(restarted.status().reason,'ready')
  // Legacy dev.172-style safeguards may still contain runtime trees; the
  // explicit reuse helper remains for those old receipts only.
  const {runColdMaintenance}=await import('../lib/cold-maintenance.mjs')
  const legacyId='11111111-1111-4111-8111-111111111111',legacySource=root+'.pre-restore-'+legacyId
  fs.mkdirSync(legacySource);put(legacySource,'character-identity.json',{version:1,id:current,createdAt:1000});put(legacySource,'embedding-runtime/embedding-model/model.gguf','legacy model')
  put(tmp,'target.portable-disaster-request.json',{version:1,id:legacyId,status:'completed',scope:'disaster',parentPid:123,currentCharacterId:current,result:{restored:true,restoredCharacterId:old,safeguardPaths:[legacySource]}})
  fs.rmSync(join(root,'embedding-runtime'),{recursive:true,force:true});put(root,python,'new active interpreter')
  const maintain=(command,extra={},ok=true)=>runColdMaintenance(command,{root,...extra},{checkStopped:()=>({ok})})
  const preview=maintain('plan-local-install-reuse');assert.deepEqual(preview.missing,['embedding-runtime']);assert.equal(fs.existsSync(join(root,'embedding-runtime')),false)
  assert.throws(()=>maintain('reuse-local-install'),/明确确认/)
  const opts={stoppedConfirmed:true,confirm:'REUSE_LOCAL_INSTALLATION'}
  assert.throws(()=>maintain('reuse-local-install',opts,false),/仍有 DSH/)
  const repaired=maintain('reuse-local-install',opts);assert.deepEqual(repaired.restored,['embedding-runtime'])
  assert.equal(fs.readFileSync(join(root,python),'utf8'),'new active interpreter');assert.equal(fs.readFileSync(join(root,'embedding-runtime/embedding-model/model.gguf'),'utf8'),'legacy model')
  assert.equal(make(root).status().reason,'ready');assert.deepEqual(maintain('reuse-local-install',opts).restored,[])
 }finally{fs.rmSync(tmp,{recursive:true,force:true})}
})


test('dev174 Windows switch retries only transient errors while paths and transaction remain safe',async()=>{
 const fs=await import('node:fs'),{tmpdir}=await import('node:os'),{join}=await import('node:path')
 const {renamePortableDirectoryWithRetry}=await import('../lib/cold-state-snapshot.mjs')
 const tmp=fs.mkdtempSync(join(tmpdir(),'dsh-switch-retry-')),a=join(tmp,'a'),b=join(tmp,'b')
 const blocked=code=>Object.assign(Error(code),{code})
 try{
  fs.mkdirSync(a);fs.writeFileSync(join(a,'original'),'safe');let calls=0;const waits=[],checks=[],events=[]
  renamePortableDirectoryWithRetry(a,b,{platform:'win32',rename:(from,to)=>{if(++calls<3)throw blocked('EPERM');fs.renameSync(from,to)},pause:ms=>waits.push(ms),beforeAttempt:i=>checks.push(i),onBlocked:e=>events.push(e)})
  assert.deepEqual(waits,[500,1000]);assert.deepEqual(checks,[1,2,3]);assert.equal(events.length,2);assert.equal(fs.readFileSync(join(b,'original'),'utf8'),'safe')
  fs.renameSync(b,a);calls=0;assert.throws(()=>renamePortableDirectoryWithRetry(a,b,{platform:'win32',rename:()=>{calls++;throw blocked('EACCES')},pause:()=>{}}),/EACCES/);assert.equal(calls,5);assert.ok(fs.existsSync(a));assert.ok(!fs.existsSync(b))
  calls=0;assert.throws(()=>renamePortableDirectoryWithRetry(a,b,{platform:'win32',rename:()=>{calls++;throw blocked('EXDEV')},pause:()=>assert.fail('unexpected retry')}),/EXDEV/);assert.equal(calls,1)
  assert.throws(()=>renamePortableDirectoryWithRetry(a,b,{platform:'win32',rename:()=>{throw blocked('EBUSY')},pause:()=>fs.mkdirSync(b)}),/路径状态已变化/);assert.ok(fs.existsSync(a))
 }finally{fs.rmSync(tmp,{recursive:true,force:true})}
})

test('dev174 maintenance lease is a blocker, and offline status and events do not copy private reasons',async()=>{
 const fs=await import('node:fs'),{tmpdir}=await import('node:os'),{join}=await import('node:path')
 const {createLifeMemoryBackup}=await import('../lib/data-backup.mjs')
 const {portableDisasterPreview,queuePortableDisaster,inspectPortableDisasterProcesses,writeDisasterMaintenanceLease,cancelPortableDisaster,canStopPortableDisaster,openPortableDisasterStatus}=await import('../lib/portable-disaster-queue.mjs')
 const tmp=fs.mkdtempSync(join(tmpdir(),'dsh-offline-status-')),root=join(tmp,'live'),id='11111111-1111-4111-8111-111111111111'
 try{
  fs.mkdirSync(root);fs.writeFileSync(join(root,'character-identity.json'),JSON.stringify({version:1,id,createdAt:1000}));const memory=createLifeMemoryBackup(root),preview=portableDisasterPreview(root,null,memory)
  const q=queuePortableDisaster({root,memory,revision:preview.revision,confirmed:true,workerScript:'fake',parentPid:91231,spawnImpl:()=>({pid:91232,unref(){}})})
  writeDisasterMaintenanceLease(root,{jobId:q.id,token:'local-test-secret-token',pid:91233});const scan=opts=>{assert.equal(opts.ignorePid,undefined);return {ok:true,conflicts:[],conflictProcesses:[]}}
  assert.equal(inspectPortableDisasterProcesses(root,q.id,{scan,isAlive:()=>true}).ok,false);assert.equal(inspectPortableDisasterProcesses(root,q.id,{scan,isAlive:()=>false}).ok,true)
  assert.equal(canStopPortableDisaster({status:'running',phase:'switch-wait',safeStop:true}),true);assert.equal(canStopPortableDisaster({status:'running',phase:'switch',safeStop:true}),false)
  const page=fs.readFileSync(q.offlineStatusPath,'utf8');assert.match(page,/http-equiv="refresh"/);assert.match(page,/请保持 DSH 完全退出/);assert.doesNotMatch(page,/local-test-secret-token/);assert.equal(join(root,'..'),tmp);assert.match(page,/最后记录（本机时间）/);assert.match(page,/<time datetime="[^"]+Z" title="UTC /);assert.match(page,/恢复中请勿启动 DSH/);
  const {EventEmitter}=await import('node:events');let opened;await openPortableDisasterStatus(root,{platform:'win32',spawnImpl:(exe,args,opts)=>{opened={exe,args,opts};const child=new EventEmitter();child.unref=()=>{};queueMicrotask(()=>child.emit('spawn'));return child}});assert.deepEqual(opened.args,[q.offlineStatusPath]);assert.equal(opened.opts.shell,false);assert.equal(opened.opts.cwd,tmp);
  cancelPortableDisaster(root,q.id);assert.match(fs.readFileSync(q.offlineStatusPath,'utf8'),/已取消/);const events=JSON.parse(fs.readFileSync(root+'.portable-disaster-events.json','utf8'));assert.equal(events.events.at(-1).status,'cancelled');assert.doesNotMatch(JSON.stringify(events),/local-test-secret-token|currentCharacterId|sources/)
 }finally{fs.rmSync(tmp,{recursive:true,force:true})}
})


test('dev174 real portable restore retries first rename and reverts when activation fails',async()=>{
 const fs=await import('node:fs'),{tmpdir}=await import('node:os'),{join}=await import('node:path')
 const {createLifeMemoryBackup}=await import('../lib/data-backup.mjs'),{restorePortableDisaster}=await import('../lib/cold-state-snapshot.mjs'),{assertColdRestoreClear}=await import('../lib/cold-restore-fence.mjs')
 const tmp=fs.mkdtempSync(join(tmpdir(),'dsh-integrated-retry-')),src=join(tmp,'src'),root=join(tmp,'root'),file=join(tmp,'backup.json'),a='11111111-1111-4111-8111-111111111111',b='22222222-2222-4222-8222-222222222222'
 try{
  for(const [dir,id] of [[src,a],[root,b]]){fs.mkdirSync(dir);fs.writeFileSync(join(dir,'character-identity.json'),JSON.stringify({version:1,id,createdAt:1000}))}
  fs.writeFileSync(join(root,'original.txt'),'keep');fs.writeFileSync(file,JSON.stringify(createLifeMemoryBackup(src)))
  const args={root,memory:file,stoppedConfirmed:true,confirm:'OVERWRITE_PORTABLE_DSH_STATE',checkStopped:()=>({ok:true})},error=()=>Object.assign(Error('simulated Windows lock'),{code:'EPERM'});let attempts=0
  assert.throws(()=>restorePortableDisaster({...args,switchRetry:{platform:'win32',pause:()=>{},rename:(from,to)=>{if(to===root){attempts++;throw error()}fs.renameSync(from,to)}}}),/已回退原资料/);assert.equal(attempts,5);assert.equal(fs.readFileSync(join(root,'original.txt'),'utf8'),'keep');assertColdRestoreClear(root)
  const phases=[];attempts=0;const result=restorePortableDisaster({...args,progress:(phase,detail)=>phases.push([phase,detail]),switchRetry:{platform:'win32',pause:()=>{},rename:(from,to)=>{if(from===root&&++attempts===1)throw error();fs.renameSync(from,to)}}})
  assert.equal(result.ok,true);assert.equal(result.reusedStage,true);assert.equal(attempts,2);assert.ok(phases.some(([p,d])=>p==='stage'&&d.reusedStage===true));assert.ok(phases.some(([p,d])=>p==='switch-wait'&&d.errorCode==='EPERM'));assert.equal(fs.readFileSync(join(result.safeguardPaths[0],'original.txt'),'utf8'),'keep');assertColdRestoreClear(root)
 }finally{fs.rmSync(tmp,{recursive:true,force:true})}
})


test('独立恢复助手提供仅限本机、一次性凭据的安全停止控制，并显示真实阶段进度',async()=>{
 const fs=await import('node:fs'),{tmpdir}=await import('node:os'),{join}=await import('node:path')
 const {createLifeMemoryBackup}=await import('../lib/data-backup.mjs')
 const {portableDisasterPreview,queuePortableDisaster,cancelPortableDisaster,runPortableDisasterJob,openPortableDisasterStatus,readPortableDisasterJob}=await import('../lib/portable-disaster-queue.mjs')
 const temp=fs.mkdtempSync(join(tmpdir(),'dsh-offline-control-')),root=join(temp,'live'),id='11111111-1111-4111-8111-111111111111'
 let releasePause,enteredPause;const entered=new Promise(resolve=>{enteredPause=resolve})
 let conflictPid=99,secondPause;const secondEntered=new Promise(resolve=>{secondPause=resolve})
 let running
 try{
  fs.mkdirSync(root);fs.writeFileSync(join(root,'character-identity.json'),JSON.stringify({version:1,id,createdAt:1000}));fs.writeFileSync(join(root,'original.txt'),'original bytes')
  const memory=createLifeMemoryBackup(root),preview=portableDisasterPreview(root,null,memory)
  const queued=queuePortableDisaster({root,memory,revision:preview.revision,confirmed:true,workerScript:'fake',parentPid:91231,spawnImpl:()=>({pid:91232,unref(){}})})
  running=runPortableDisasterJob({root,jobId:queued.id,isAlive:()=>false,inspectProcesses:()=>({ok:false,conflicts:['python.exe'],conflictProcesses:[{name:'python.exe',pid:conflictPid}]}),pause:()=>{if(conflictPid===99)enteredPause();else secondPause();return new Promise(resolve=>{releasePause=resolve})}})
  await entered
  const sidecar=JSON.parse(fs.readFileSync(root+'.portable-disaster-control.json','utf8'))
  assert.equal(sidecar.id,queued.id);assert.equal(Object.hasOwn(sidecar,'token'),false)
  const base=`http://127.0.0.1:${sidecar.port}/${sidecar.nonce}/`
  const page=await (await fetch(base)).text()
  const bootstrap=page.match(/window\.__dshOfflineControl=(\{[^;]+\});/)
  assert.ok(bootstrap,'authenticated control bootstrap is injected only into the loopback response')
  const control=JSON.parse(bootstrap[1]);assert.equal(control.id,queued.id);assert.equal(control.canStop,true)
  assert.match(page,/恢复进度/);assert.match(page,/取消预约/);assert.match(page,/打开可交互恢复助手/);assert.match(page,/动态状态每 2 秒刷新/)
  assert.doesNotMatch(fs.readFileSync(queued.offlineStatusPath,'utf8'),/window\.__dshOfflineControl=\{/);assert.doesNotMatch(fs.readFileSync(queued.offlineStatusPath,'utf8'),new RegExp(control.token))
  assert.doesNotMatch(fs.readFileSync(root+'.portable-disaster-events.json','utf8'),new RegExp(control.token))
  const {EventEmitter}=await import('node:events');let opened
  await openPortableDisasterStatus(root,{platform:'win32',spawnImpl:(exe,args,opts)=>{opened={exe,args,opts};const child=new EventEmitter();child.unref=()=>{};queueMicrotask(()=>child.emit('spawn'));return child}})
  assert.match(opened.args[0],/^http:\/\/127\.0\.0\.1:/)
  conflictPid=100;releasePause();await secondEntered
  const latest=await (await fetch(base+'status')).json()
  assert.deepEqual(latest.conflicts,[{name:'python.exe',pid:100}])
  assert.match(fs.readFileSync(queued.offlineStatusPath,'utf8'),/python\.exe \(PID 100\)/)
  const wrongOrigin=await fetch(base+'stop',{method:'POST',headers:{origin:'https://evil.example','content-type':'application/json','x-dsh-offline-control':control.token},body:JSON.stringify({id:queued.id})})
  assert.equal(wrongOrigin.status,403)
  const wrongToken=await fetch(base+'stop',{method:'POST',headers:{origin:`http://127.0.0.1:${sidecar.port}`,'content-type':'application/json','x-dsh-offline-control':'wrong-token'},body:JSON.stringify({id:queued.id})})
  assert.equal(wrongToken.status,403)
  const stopped=await fetch(base+'stop',{method:'POST',headers:{origin:`http://127.0.0.1:${sidecar.port}`,'content-type':'application/json','x-dsh-offline-control':control.token},body:JSON.stringify({id:queued.id})})
  assert.equal(stopped.status,200);assert.equal((await stopped.json()).status,'cancelled')
  const replay=await fetch(base+'stop',{method:'POST',headers:{origin:`http://127.0.0.1:${sidecar.port}`,'content-type':'application/json','x-dsh-offline-control':control.token},body:JSON.stringify({id:queued.id})})
  assert.equal(replay.status,409,'the per-job stop credential is consumed after one accepted request')
  releasePause();const result=await running;assert.equal(result.ok,false);assert.equal(readPortableDisasterJob(root).status,'cancelled')
  assert.equal(fs.readFileSync(join(root,'original.txt'),'utf8'),'original bytes')
 }finally{try{const current=readPortableDisasterJob(root);if(current.status==='waiting')cancelPortableDisaster(root,current.id)}catch{}releasePause?.();if(running)await running.catch(()=>{});fs.rmSync(temp,{recursive:true,force:true})}
})

test('灾难恢复完成并确认后，弹窗压缩为单行状态并保留可展开的完整结果',()=>{
 for(const id of ['disaster-job-expand','disaster-job-details'])assert.ok(html.includes(`id="${id}"`),id)
 assert.match(html,/data-acknowledged=true/)
 assert.match(ui,/✓ 上次覆盖式恢复已完成/)
 assert.match(ui,/查看完整恢复结果/)
 assert.match(ui,/details\.hidden=!details\.hidden/)
})

test('dev175 owner preconfirms matching local login before restore and online review needs no second restart',async()=>{
 const fs=await import('node:fs'),{tmpdir}=await import('node:os'),{join}=await import('node:path')
 const {createLifeMemoryBackup}=await import('../lib/data-backup.mjs'),{restorePortableDisaster}=await import('../lib/cold-state-snapshot.mjs'),{createAccountBinding}=await import('../lib/account-binding.mjs')
 const tmp=fs.mkdtempSync(join(tmpdir(),'dsh-preconfirm-')),src=join(tmp,'source'),root=join(tmp,'target'),memory=join(tmp,'memory.json')
 const make=(dir,verifier=async c=>({uid:c.dedeuserid,username:'fixture'}))=>createAccountBinding({dataDir:dir,verifier})
 try{
  fs.mkdirSync(src);fs.mkdirSync(root);const old=make(src).characterId();fs.writeFileSync(memory,JSON.stringify(createLifeMemoryBackup(src)))
  fs.writeFileSync(join(root,'bili_credential.json'),JSON.stringify({dedeuserid:'12345',sessdata:'fixture-session',bili_jct:'fixture-csrf',buvid3:'fixture'}));const account=make(root),current=account.characterId();
  await assert.rejects(()=>account.prepareRestoreLogin('99999'),/账号已变化/);const choice=await account.prepareRestoreLogin('12345');
  const args={root,memory,stoppedConfirmed:true,confirm:'OVERWRITE_PORTABLE_DSH_STATE',checkStopped:()=>({ok:true})};
  assert.throws(()=>restorePortableDisaster({...args,localAccountChoice:{...choice,digest:'0'.repeat(64)}}),/登录已变化/);assert.equal(make(root).characterId(),current);
  const result=restorePortableDisaster({...args,localAccountChoice:choice});assert.equal(result.localLoginPreconfirmed,true);assert.equal(result.localLoginStaged,false);
  const restarted=make(root);assert.equal(restarted.characterId(),old);assert.equal(restarted.status().reason,'restore-review-required');assert.equal(restarted.status().restartRequired,false);assert.equal(restarted.status().pendingUid,'');assert.equal(restarted.status().activeUid,'12345');assert.equal(restarted.legacyOriginalAccount(),false);
  const invalid=make(root,async()=>({uid:'99999'}));await assert.rejects(()=>invalid.resumeVerified({expectedUid:'12345'}),/在线核验未通过/);assert.ok(fs.existsSync(join(root,'restore-freeze.json')));
  await restarted.resumeVerified({expectedUid:'12345'});assert.equal(restarted.status().reason,'ready');assert.equal(fs.existsSync(join(root,'restore-freeze.json')),false)
 }finally{fs.rmSync(tmp,{recursive:true,force:true})}
})


test('dev175 recovery warning and local account choice are reachable from actual management and maintenance UI',()=>{
 for(const id of ['disaster-local-account','disaster-local-account-text','disaster-offline-open','restore-reservation-offline'])assert.ok(html.includes(`id="${id}"`),id)
 assert.match(html,/恢复完成前不要重新启动/);assert.match(ui,/reuseLocalAccount:\$\('disaster-local-account'\)\.checked/);assert.match(ui,/disaster-local-account-row'\)\.hidden=!p\.localAccountUid/);assert.match(ui,/\/disaster-restore\/open-status/);assert.match(host,/accountBinding\.resumeVerified/);assert.match(source('lib/migration-wait.js'),/api\+'\/open-status'/)
})


test('完整业务包可直接预约同角色记忆回退，但不能覆盖其未备份的私密数据',async()=>{
 const fs=await import('node:fs'),{tmpdir}=await import('node:os'),{join}=await import('node:path');const {createBackup}=await import('../lib/data-backup.mjs');const {portableDisasterPreview,queuePortableDisaster,runPortableDisasterJob}=await import('../lib/portable-disaster-queue.mjs')
 const tmp=fs.mkdtempSync(join(tmpdir(),'dsh-business-memory-')),root=join(tmp,'live'),id='11111111-1111-4111-8111-111111111111'
 const put=(name,value)=>{const p=join(root,name);fs.mkdirSync(join(p,'..'),{recursive:true});fs.writeFileSync(p,typeof value==='string'?value:JSON.stringify(value))}
 const ep=text=>({version:1,episodes:[{id:'ep-demo',kind:'watch',stage:'clear',text,at:1772450000000}],archiveKeys:[],updatedAt:1772450001000})
 try{
  put('character-identity.json',{version:1,id,createdAt:1000});put('life-memory/episodic.json',ep('备份'));const backup=createBackup({root,config:{personaPrompt:'旧配置'}});assert.equal(fs.existsSync(join(root,'long-term-memory/dafeiyu.json')),false)
  put('life-memory/episodic.json',ep('当前'));put('duty.md','保留当前规则');put('config.json',{masterEnabled:false,personaPrompt:'当前配置'})
  put('life-memory/private-insights.json',{version:1,insights:[{id:'private'}]});assert.throws(()=>portableDisasterPreview(root,backup,null,'memory'),/私密记忆/);fs.rmSync(join(root,'life-memory/private-insights.json'))
  const preview=portableDisasterPreview(root,backup,null,'memory');assert.equal(preview.memorySource,'business');assert.equal(preview.scope,'memory')
  const queued=queuePortableDisaster({root,business:backup,scope:'memory',revision:preview.revision,confirmed:true,workerScript:'fake',parentPid:91231,spawnImpl:()=>({pid:process.pid,unref(){}})})
  const result=await runPortableDisasterJob({root,jobId:queued.id,isAlive:()=>false,inspectProcesses:()=>({ok:true})});assert.equal(result.ok,true,JSON.stringify(result));assert.equal(JSON.parse(fs.readFileSync(join(root,'life-memory/episodic.json'))).episodes[0].text,'备份');assert.deepEqual(JSON.parse(fs.readFileSync(join(root,'long-term-memory/dafeiyu.json'))).memories,[]);assert.equal(fs.readFileSync(join(root,'duty.md'),'utf8'),'保留当前规则');assert.equal(JSON.parse(fs.readFileSync(join(root,'config.json'))).personaPrompt,'当前配置');assert.equal(JSON.parse(fs.readFileSync(join(result.safeguardPaths[0],'life-memory/episodic.json'))).episodes[0].text,'当前')
 }finally{fs.rmSync(tmp,{recursive:true,force:true})}
})


test('历史业务包缺少长期层时仅经明确确认置空，停机事务保留原长期记忆',async()=>{
 const fs=await import('node:fs'),{tmpdir}=await import('node:os'),{join}=await import('node:path');const {createBackup,validateBackup}=await import('../lib/data-backup.mjs');const {portableDisasterPreview,queuePortableDisaster,runPortableDisasterJob}=await import('../lib/portable-disaster-queue.mjs');const {restorePortableMemoryRollback}=await import('../lib/cold-state-snapshot.mjs')
 const tmp=fs.mkdtempSync(join(tmpdir(),'dsh-legacy-memory-')),root=join(tmp,'live'),id='11111111-1111-4111-8111-111111111111',name='long-term-memory/dafeiyu.json',legacy='long-term-memory/old-session.json'
 const put=(n,v)=>{const p=join(root,n);fs.mkdirSync(join(p,'..'),{recursive:true});fs.writeFileSync(p,JSON.stringify(v))}
 const ep=text=>({version:1,episodes:[{id:'ep-demo',kind:'watch',stage:'clear',text,at:1772450000000}],archiveKeys:[],updatedAt:1772450001000})
 try{
  put('character-identity.json',{version:1,id,createdAt:1000});put('life-memory/episodic.json',ep('备份'))
  const backup=createBackup({root,config:{}});delete backup.files[name];delete backup.manifest.files[name];const sealed=JSON.stringify(backup);assert.equal(validateBackup(backup).memoryCore.longTerm,false)
  put('life-memory/episodic.json',ep('当前'));put('config.json',{masterEnabled:true,personaPrompt:'当前配置'});const current={version:3,scope:'dafeiyu-identity',memories:[{id:'later',text:'新记忆'}],traces:[],deleted:[]};put(name,current);put(legacy,{version:2,memories:[{id:'legacy',text:'旧会话记忆'}],traces:[],deleted:[]})
  const preview=portableDisasterPreview(root,backup,null,'memory');assert.equal(preview.clearMissingLongTerm,true);assert.equal(JSON.stringify(backup),sealed)
  const args={root,business:backup,scope:'memory',revision:preview.revision,confirmed:true,workerScript:'fake',parentPid:91231,spawnImpl:()=>({pid:process.pid,unref(){}})}
  assert.throws(()=>queuePortableDisaster(args),/明确确认清空/);assert.deepEqual(JSON.parse(fs.readFileSync(join(root,name))),current)
  const snapshot=join(tmp,'source.json');fs.writeFileSync(snapshot,sealed);assert.throws(()=>restorePortableMemoryRollback({root,snapshot,stoppedConfirmed:true,confirm:'OVERWRITE_PORTABLE_DSH_STATE',checkStopped:()=>({ok:true})}),/请先确认/)
  put('life-memory/private-insights.json',{version:1,insights:[{id:'private'}]});assert.throws(()=>portableDisasterPreview(root,backup,null,'memory'),/私密记忆/);fs.rmSync(join(root,'life-memory/private-insights.json'))
  const corrupt=structuredClone(backup);corrupt.files['life-memory/episodic.json']='{}';assert.throws(()=>portableDisasterPreview(root,corrupt,null,'memory'))
  const queued=queuePortableDisaster({...args,clearMissingLongTerm:true});const result=await runPortableDisasterJob({root,jobId:queued.id,isAlive:()=>false,inspectProcesses:()=>({ok:true})});assert.equal(result.ok,true,JSON.stringify(result));assert.equal(JSON.stringify(backup),sealed);assert.equal(fs.readFileSync(snapshot,'utf8'),sealed)
  assert.equal(JSON.parse(fs.readFileSync(join(root,'life-memory/episodic.json'))).episodes[0].text,'备份');assert.deepEqual(JSON.parse(fs.readFileSync(join(root,name))).memories,[]);assert.equal(fs.existsSync(join(root,legacy)),false);assert.deepEqual(JSON.parse(fs.readFileSync(join(result.safeguardPaths[0],name))),current);assert.equal(fs.existsSync(join(result.safeguardPaths[0],legacy)),true);assert.equal(JSON.parse(fs.readFileSync(join(root,'config.json'))).masterEnabled,false);assert.equal(JSON.parse(fs.readFileSync(join(root,'config.json'))).personaPrompt,'当前配置')
 }finally{fs.rmSync(tmp,{recursive:true,force:true})}
})

test('portable stage reuse requires exact current original and verified stage; altered stage is not activated',async()=>{
 const fs=await import('node:fs'),{tmpdir}=await import('node:os'),{join}=await import('node:path');const {createLifeMemoryBackup}=await import('../lib/data-backup.mjs');const {restorePortableDisaster}=await import('../lib/cold-state-snapshot.mjs')
 const tmp=fs.mkdtempSync(join(tmpdir(),'dsh-stage-proof-')),src=join(tmp,'src'),root=join(tmp,'root'),file=join(tmp,'backup.json')
 try{
  for(const [dir,id] of [[src,'11111111-1111-4111-8111-111111111111'],[root,'22222222-2222-4222-8222-222222222222']]){fs.mkdirSync(dir);fs.writeFileSync(join(dir,'character-identity.json'),JSON.stringify({version:1,id,createdAt:1000}))}
  fs.writeFileSync(file,JSON.stringify(createLifeMemoryBackup(src)));const args={root,memory:file,stoppedConfirmed:true,confirm:'OVERWRITE_PORTABLE_DSH_STATE',checkStopped:()=>({ok:true})},blocked={platform:'win32',pause:()=>{},rename:()=>{throw Object.assign(Error('locked'),{code:'EPERM'})}}
  assert.throws(()=>restorePortableDisaster({...args,switchRetry:blocked}),/已回退原资料/);const receipt=()=>JSON.parse(fs.readFileSync(root+'.portable-disaster-stage-v1.json','utf8'));const first=receipt().id
  fs.writeFileSync(join(root,'changed.txt'),'new data');assert.throws(()=>restorePortableDisaster({...args,switchRetry:blocked}),/已回退原资料/);const second=receipt().id;assert.notEqual(first,second)
  fs.writeFileSync(join(root+'.cold-stage-'+second,'tampered.txt'),'do not activate');const result=restorePortableDisaster(args);assert.equal(result.ok,true);assert.equal(result.reusedStage,false);assert.equal(fs.existsSync(join(root,'tampered.txt')),false);assert.ok(fs.existsSync(root+'.cold-stage-'+first));assert.ok(fs.existsSync(root+'.cold-stage-'+second));assert.equal(fs.readFileSync(join(result.safeguardPaths[0],'changed.txt'),'utf8'),'new data')
 }finally{fs.rmSync(tmp,{recursive:true,force:true})}
})

test('dev179 disaster restore preserves machine runtime trees and junction-like links without copying or following them',async()=>{
 const fs=await import('node:fs'),{tmpdir}=await import('node:os'),{join}=await import('node:path')
 const {createLifeMemoryBackup}=await import('../lib/data-backup.mjs')
 const {restorePortableDisaster}=await import('../lib/cold-state-snapshot.mjs')
 const tmp=fs.mkdtempSync(join(tmpdir(),'dsh-runtime-anchor-')),src=join(tmp,'source'),root=join(tmp,'target'),external=join(tmp,'external-python'),memory=join(tmp,'memory.json')
 const put=(base,name,data)=>{const p=join(base,name);fs.mkdirSync(join(p,'..'),{recursive:true});fs.writeFileSync(p,typeof data==='string'?data:JSON.stringify(data))}
 const args={root,memory,stoppedConfirmed:true,confirm:'OVERWRITE_PORTABLE_DSH_STATE',checkStopped:()=>({ok:true})}
 const old='11111111-1111-4111-8111-111111111111',current='22222222-2222-4222-8222-222222222222'
 try{
  fs.mkdirSync(src);fs.mkdirSync(root);fs.mkdirSync(external)
  put(src,'character-identity.json',{version:1,id:old,createdAt:1000});put(root,'character-identity.json',{version:1,id:current,createdAt:2000})
  put(external,'python.exe','uv managed Python bytes must remain untouched')
  put(root,'.venv/pyvenv.cfg',`home = ${join(root,'uv-python')}\nversion_info = 3.12\n`)
  // File symlinks require Developer Mode or elevation on Windows. Exercise
  // them where permitted; on a standard unelevated Windows runner, retain
  // coverage through the directory junction below instead of failing setup.
  const fileLink=join(root,'.venv/python-base');let fileLinkBefore=null
  try{
    if(process.env.DSH_TEST_DISABLE_FILE_SYMLINK!=='1'){fs.symlinkSync('../uv-python/python.exe',fileLink,'file');fileLinkBefore=fs.readlinkSync(fileLink)}
  }catch(error){if(process.platform!=='win32'||!['EPERM','EACCES','UNKNOWN'].includes(error.code))throw error}
  fs.symlinkSync(external,join(root,'uv-python'),'junction')
  const assertFileLinkUnchanged=()=>{
    if(fileLinkBefore!==null)assert.equal(fs.readlinkSync(fileLink),fileLinkBefore)
    else assert.equal(fs.existsSync(fileLink),false)
  }
  put(root,'config.json',{pythonPath:join(root,'.venv','Scripts','python.exe'),visionPythonPath:'D:/vision/.venv/Scripts/python.exe',asrModelPath:'D:/models/whisper',masterEnabled:true})
  put(root,'original-business.txt','keep me on rollback')
  put(tmp,'memory.json',createLifeMemoryBackup(src))
  const targetBefore=fs.readFileSync(join(external,'python.exe'),'utf8'),linkBefore=fs.readlinkSync(join(root,'uv-python'))
  assert.throws(()=>restorePortableDisaster({...args,progress:phase=>{if(phase==='verify-live')throw Error('force rollback after runtime return')}}),/已回退原资料/)
  assert.equal(fs.readFileSync(join(root,'original-business.txt'),'utf8'),'keep me on rollback')
  assert.equal(fs.readlinkSync(join(root,'uv-python')),linkBefore)
  assert.equal(fs.lstatSync(join(root,'uv-python')).isSymbolicLink(),true)
  assert.equal(fs.readFileSync(join(external,'python.exe'),'utf8'),targetBefore)
  assert.equal(fs.readFileSync(join(root,'.venv/pyvenv.cfg'),'utf8'),`home = ${join(root,'uv-python')}\nversion_info = 3.12\n`)
  assertFileLinkUnchanged()
  assert.equal(fs.readdirSync(tmp).some(name=>name.startsWith('target.portable-runtime-')),false)
  assert.throws(()=>restorePortableDisaster({...args,switchRetry:{platform:'win32',pause:()=>{},rename:(from,to)=>{
    if(from.includes('.cold-stage-')&&to===root)throw Object.assign(Error('injected activation lock'),{code:'EPERM'})
    fs.renameSync(from,to)
  }}}),/已回退原资料/)
  assert.equal(JSON.parse(fs.readFileSync(join(root,'character-identity.json'))).id,current)
  assert.equal(fs.readlinkSync(join(root,'uv-python')),linkBefore);assert.equal(fs.readFileSync(join(external,'python.exe'),'utf8'),targetBefore)
  assertFileLinkUnchanged()
  assert.equal(fs.readdirSync(tmp).some(name=>name.startsWith('target.portable-runtime-')),false)
  const result=restorePortableDisaster(args)
  assert.equal(result.ok,true);assert.equal(result.localInstallation.strategy,'preserved-in-place')
  assert.equal(fs.readlinkSync(join(root,'uv-python')),linkBefore)
  assert.equal(fs.lstatSync(join(root,'uv-python')).isSymbolicLink(),true)
  assert.equal(fs.readFileSync(join(external,'python.exe'),'utf8'),targetBefore)
  assertFileLinkUnchanged()
  assert.equal(fs.existsSync(join(result.safeguardPaths[0],'uv-python')),false)
  assert.equal(fs.readdirSync(tmp).some(name=>name.startsWith('target.portable-runtime-')),false)
 }finally{fs.rmSync(tmp,{recursive:true,force:true})}
})

test('dev179 keeps an already-broken venv exactly as-is and never recreates a missing uv-python during disaster restore',async()=>{
 const fs=await import('node:fs'),{tmpdir}=await import('node:os'),{join}=await import('node:path')
 const {createLifeMemoryBackup}=await import('../lib/data-backup.mjs')
 const {restorePortableDisaster}=await import('../lib/cold-state-snapshot.mjs')
 const tmp=fs.mkdtempSync(join(tmpdir(),'dsh-broken-uv-preserve-')),src=join(tmp,'source'),root=join(tmp,'target'),memory=join(tmp,'memory.json')
 const put=(base,name,data)=>{const p=join(base,name);fs.mkdirSync(join(p,'..'),{recursive:true});fs.writeFileSync(p,typeof data==='string'?data:JSON.stringify(data))}
 const old='11111111-1111-4111-8111-111111111111',current='22222222-2222-4222-8222-222222222222',base=join(root,'uv-python','cpython-3.12-windows-x86_64-none')
 try{
  fs.mkdirSync(src);fs.mkdirSync(root);put(src,'character-identity.json',{version:1,id:old,createdAt:1000});put(root,'character-identity.json',{version:1,id:current,createdAt:2000})
  put(root,'.venv/pyvenv.cfg',`home = ${base}\nimplementation = CPython\nversion_info = 3.12\n`);put(root,'.venv/Scripts/python.exe','existing uv trampoline bytes')
  put(root,'config.json',{pythonPath:join(root,'.venv','Scripts','python.exe'),masterEnabled:false});put(root,'business.txt','old business')
  put(tmp,'memory.json',createLifeMemoryBackup(src))
  const beforeCfg=fs.readFileSync(join(root,'.venv/pyvenv.cfg'),'utf8'),beforeExe=fs.readFileSync(join(root,'.venv/Scripts/python.exe'),'utf8')
  const result=restorePortableDisaster({root,memory,stoppedConfirmed:true,confirm:'OVERWRITE_PORTABLE_DSH_STATE',checkStopped:()=>({ok:true})})
  assert.equal(result.ok,true);assert.equal(fs.existsSync(join(root,'uv-python')),false)
  assert.equal(fs.readFileSync(join(root,'.venv/pyvenv.cfg'),'utf8'),beforeCfg);assert.equal(fs.readFileSync(join(root,'.venv/Scripts/python.exe'),'utf8'),beforeExe)
  assert.equal(JSON.parse(fs.readFileSync(join(root,'config.json'))).pythonPath,join(root,'.venv','Scripts','python.exe'))
  assert.equal(result.safeguardExcludesLocalRuntime,true);assert.equal(fs.existsSync(join(result.safeguardPaths[0],'.venv')),false);assert.ok(result.localInstallation.absentAtCoreRoot.includes('uv-python'))
 }finally{fs.rmSync(tmp,{recursive:true,force:true})}
})

test('offline rollback launcher uses installed runtime and publishes verified rollback after a killed memory transaction',async()=>{
 const fs=await import('node:fs'),{tmpdir}=await import('node:os'),{join}=await import('node:path'),{spawnSync}=await import('node:child_process')
 const {createLifeMemoryBackup}=await import('../lib/data-backup.mjs')
 const {portableDisasterPreview,queuePortableDisaster,rollbackPortableDisasterJob,readPortableDisasterJob,reconcilePortableDisasterJob,buildPortableRollbackLauncher}=await import('../lib/portable-disaster-queue.mjs')
 const {assertColdRestoreClear}=await import('../lib/cold-restore-fence.mjs')
 const tmp=fs.mkdtempSync(join(tmpdir(),'dsh-rescue-')),root=join(tmp,'live'),file=join(tmp,'backup.json'),id='11111111-1111-4111-8111-111111111111'
 const put=(p,v)=>{fs.mkdirSync(join(p,'..'),{recursive:true});fs.writeFileSync(p,JSON.stringify(v))}
 const ep=text=>({version:1,episodes:[{id:'ep-demo',kind:'watch',stage:'clear',text,at:1772450000000}],archiveKeys:[],updatedAt:1772450000000})
 try{
  put(join(root,'character-identity.json'),{version:1,id,createdAt:1000});put(join(root,'life-memory/episodic.json'),ep('backup'));put(join(root,'config.json'),{masterEnabled:false})
  const memory=createLifeMemoryBackup(root);fs.writeFileSync(file,JSON.stringify(memory));put(join(root,'life-memory/episodic.json'),ep('original'))
  const preview=portableDisasterPreview(root,null,memory),job=queuePortableDisaster({root,memory,revision:preview.revision,confirmed:true,workerScript:'fake',parentPid:91231,spawnImpl:()=>({pid:91232,unref(){}})})
  const args={root,memory:file,portableJobId:job.id,stoppedConfirmed:true,confirm:'OVERWRITE_PORTABLE_DSH_STATE'}
  const moduleUrl=new URL('../lib/cold-state-snapshot.mjs',import.meta.url).href
  const run=spawnSync(process.execPath,['--input-type=module','-e',`import {restorePortableMemoryRollback} from ${JSON.stringify(moduleUrl)};restorePortableMemoryRollback({...${JSON.stringify(args)},checkStopped:()=>({ok:true}),progress:s=>{if(s==='verify-live')process.exit(91)}})`],{encoding:'utf8'})
  assert.equal(run.status,91,run.stderr);assert.throws(()=>assertColdRestoreClear(root))
  assert.equal(reconcilePortableDisasterJob(root,{isAlive:()=>false}).status,'failed')
  const rollback={root,jobId:job.id,stoppedConfirmed:true,confirm:'ROLLBACK_FULL_DSH_STATE',checkStopped:()=>({ok:true})}
  assert.throws(()=>rollbackPortableDisasterJob({...rollback,jobId:id}));assert.throws(()=>rollbackPortableDisasterJob({...rollback,checkStopped:()=>({ok:false,conflicts:['node.exe']})}));assert.throws(()=>assertColdRestoreClear(root))
  assert.equal(rollbackPortableDisasterJob(rollback).rolledBack,true);assertColdRestoreClear(root)
  assert.equal(JSON.parse(fs.readFileSync(join(root,'life-memory/episodic.json'))).episodes[0].text,'original')
  assert.equal(readPortableDisasterJob(root).rollbackVerified,true);assert.match(fs.readFileSync(job.offlineStatusPath,'utf8'),/已安全回滚/);assert.equal(rollbackPortableDisasterJob(rollback).alreadySettled,true)
  const cmd=buildPortableRollbackLauncher("C:\\鱼的资料'夹",job.id,{runtime:'C:\\DSH\\node.exe',script:'C:\\插件\\tools\\cold-maintenance.mjs'});assert.match(cmd,/^[\x00-\x7f]+$/)
  const decoded=Buffer.from(cmd.match(/-EncodedCommand ([A-Za-z0-9+/=]+)/)[1],'base64').toString('utf16le');assert.match(decoded,/rollback-portable-request/);assert.ok(decoded.includes(job.id));assert.ok(decoded.includes("鱼的资料''夹"))
 }finally{fs.rmSync(tmp,{recursive:true,force:true})}
})


test('scoped rollback restores ordinary old experiences without reviving current forgetting or revoked evictions',async()=>{
 const fs=await import('node:fs'),{tmpdir}=await import('node:os'),{join}=await import('node:path')
 const {createLifeMemoryBackup}=await import('../lib/data-backup.mjs'),{restorePortableMemoryRollback}=await import('../lib/cold-state-snapshot.mjs')
 const tmp=fs.mkdtempSync(join(tmpdir(),'dsh-memory-forgetting-')),root=join(tmp,'live'),file=join(tmp,'backup.json')
 const put=(name,value)=>{const p=join(root,name);fs.mkdirSync(join(p,'..'),{recursive:true});fs.writeFileSync(p,JSON.stringify(value))}
 const ids=['e-111111111111111111','e-222222222222222222','e-333333333333333333','e-444444444444444444','e-555555555555555555']
 const ep=(id,text,stage='clear')=>({id,kind:'watch',stage,text,at:1772450000000})
 const snap=episodes=>({version:1,episodes,archiveKeys:episodes.map(x=>x.id),updatedAt:1772450001000})
 try{
  put('character-identity.json',{version:1,id:'11111111-1111-4111-8111-111111111111',createdAt:1000})
  const old=snap(ids.slice(0,4).map(id=>ep(id,'old '+id)));put('life-memory/episodic.json',old)
  const backup=createLifeMemoryBackup(root);fs.writeFileSync(file,JSON.stringify(backup));const original=fs.readFileSync(file)
  const live=snap([ep(ids[0],'new text'),ep(ids[1],'faded','fuzzy'),ep(ids[2],'','forgotten'),ep(ids[4],'new experience')]);live.archiveKeys.push(ids[3]);put('life-memory/episodic.json',live);put('detail-protection/revocations-v1.json',{version:1,ids:ids.slice(1,4)})
  const result=restorePortableMemoryRollback({root,memory:file,stoppedConfirmed:true,confirm:'OVERWRITE_PORTABLE_DSH_STATE',checkStopped:()=>({ok:true})});assert.equal(result.ok,true)
  const after=JSON.parse(fs.readFileSync(join(root,'life-memory/episodic.json'),'utf8'))
  assert.deepEqual(after.episodes,[old.episodes[0],live.episodes[1],live.episodes[2]])
  assert.deepEqual(JSON.parse(fs.readFileSync(join(root,'detail-protection/revocations-v1.json'),'utf8')).ids,ids.slice(1,4))
  assert.ok(after.archiveKeys.includes(ids[3]));assert.deepEqual(fs.readFileSync(file),original)
  assert.deepEqual(JSON.parse(fs.readFileSync(join(result.safeguardPaths[0],'life-memory/episodic.json'),'utf8')),live)
 }finally{fs.rmSync(tmp,{recursive:true,force:true})}
})


test('same-character memory rollback keeps identity deletion history without restoring deleted rows',async()=>{
 const fs=await import('node:fs'),{tmpdir}=await import('node:os'),{join}=await import('node:path')
 const {createLifeMemoryBackup,createBackup}=await import('../lib/data-backup.mjs'),{restorePortableMemoryRollback}=await import('../lib/cold-state-snapshot.mjs')
 const tmp=fs.mkdtempSync(join(tmpdir(),'dsh-identity-forgetting-')),name='long-term-memory/dafeiyu.json'
 const row=(id,text)=>({id,text,category:'event',importance:.7,tags:[],at:'2026-12-01T00:00:00.000Z'})
 const removed=(id,text,deletedAt)=>({...row(id,text),deletedAt})
 const oldDeleted=removed('old-deleted','historical deletion','2026-12-02T00:00:00.000Z'),newDeleted=removed('removed','same text','2026-12-09T00:00:00.000Z')
 const snap=(memories,deleted)=>({version:3,scope:'dafeiyu-identity',policy:{},memories,traces:[],deleted,migration:{legacySessionFiles:[]}})
 try{
  for(const kind of ['standalone','business']){
   const root=join(tmp,kind),file=join(tmp,kind+'.json')
   const put=(name,value)=>{const p=join(root,name);fs.mkdirSync(join(p,'..'),{recursive:true});fs.writeFileSync(p,JSON.stringify(value))}
   put('character-identity.json',{version:1,id:'11111111-1111-4111-8111-111111111111',createdAt:1000})
   put('life-memory/episodic.json',{version:1,episodes:[],archiveKeys:[],updatedAt:0})
   const old=snap([row('removed','same text'),row('keep','same text')],[oldDeleted]);put(name,old)
   const backup=kind==='standalone'?createLifeMemoryBackup(root):createBackup({root,config:{}})
   fs.writeFileSync(file,JSON.stringify(backup));const original=fs.readFileSync(file)
   const live=snap([row('later','later memory')],[newDeleted]);put(name,live)
   const result=restorePortableMemoryRollback({root,[kind==='standalone'?'memory':'snapshot']:file,stoppedConfirmed:true,confirm:'OVERWRITE_PORTABLE_DSH_STATE',checkStopped:()=>({ok:true})});assert.equal(result.ok,true)
   const after=JSON.parse(fs.readFileSync(join(root,name),'utf8'))
   assert.deepEqual(after.memories,[old.memories[1]]);assert.deepEqual(after.deleted,[oldDeleted,newDeleted])
   assert.deepEqual(fs.readFileSync(file),original);assert.deepEqual(JSON.parse(fs.readFileSync(join(result.safeguardPaths[0],name),'utf8')),live)
  }
 }finally{fs.rmSync(tmp,{recursive:true,force:true})}
})


test('identity rollback retains existing capacity and refuses to discard deletion history',async()=>{
 const fs=await import('node:fs'),{tmpdir}=await import('node:os'),{join}=await import('node:path')
 const {createLifeMemoryBackup}=await import('../lib/data-backup.mjs'),{restorePortableMemoryRollback}=await import('../lib/cold-state-snapshot.mjs')
 const tmp=fs.mkdtempSync(join(tmpdir(),'dsh-identity-deletion-capacity-')),root=join(tmp,'live'),name='long-term-memory/dafeiyu.json',file=join(tmp,'backup.json')
 const put=(n,v)=>{const p=join(root,n);fs.mkdirSync(join(p,'..'),{recursive:true});fs.writeFileSync(p,JSON.stringify(v))}
 const row=id=>({id,text:'history '+id,category:'event',importance:.7,tags:[],deletedAt:'2026-12-01T00:00:00.000Z'})
 const snap=deleted=>({version:3,scope:'dafeiyu-identity',policy:{},memories:[],traces:[],deleted,migration:{legacySessionFiles:[]}})
 try{
  put('character-identity.json',{version:1,id:'11111111-1111-4111-8111-111111111111',createdAt:1000})
  put('life-memory/episodic.json',{version:1,episodes:[],archiveKeys:[],updatedAt:0})
  put(name,snap([row('shared'),row('old-only')]))
  fs.writeFileSync(file,JSON.stringify(createLifeMemoryBackup(root)))
  const original=fs.readFileSync(file)
  const live=snap([{...row('shared'),deletedAt:'2026-12-09T00:00:00.000Z'},...Array.from({length:1499},(_,i)=>row('current-'+i))]);put(name,live)
  const args={root,memory:file,stoppedConfirmed:true,confirm:'OVERWRITE_PORTABLE_DSH_STATE',checkStopped:()=>({ok:true})}
  assert.throws(()=>restorePortableMemoryRollback(args),/结构不兼容/)
  assert.deepEqual(JSON.parse(fs.readFileSync(join(root,name),'utf8')),live);assert.deepEqual(fs.readFileSync(file),original)
  live.deleted.pop();put(name,live)
  assert.equal(restorePortableMemoryRollback(args).ok,true)
  const after=JSON.parse(fs.readFileSync(join(root,name),'utf8'))
  assert.deepEqual(after.deleted,[row('old-only'),...live.deleted]);assert.equal(after.deleted.length,1500)
 }finally{fs.rmSync(tmp,{recursive:true,force:true})}
})


test('Windows portable helper selects independently verified Node instead of relaunching branded DSH runtime',async()=>{
 const {resolvePortableDisasterRuntime,buildPortableRollbackLauncher}=await import('../lib/portable-disaster-queue.mjs')
 const runtime='C:\\Apps\\DSH NEXT.exe',root='D:\\鱼的资料\\bili-duty',script='C:\\插件\\tools\\cold-maintenance.mjs',node='C:\\Program Files\\nodejs\\node.exe'
 const env={ProgramFiles:'C:\\Program Files',Path:'D:\\untrusted',ELECTRON_RUN_AS_NODE:'1',NODE_OPTIONS:'--require host-preload.js',NODE_PATH:'host-modules',node_options:'--require other-host-preload.js'}
 const calls=[]
 const opts={root,script,platform:'win32',runtime,electron:true,env,exists:p=>p===node,exec:(exe,args,opts)=>{calls.push({exe,args,opts});return {status:0,stdout:'portable-node-ready'}}}
 const route=resolvePortableDisasterRuntime(opts)
 assert.equal(route.source,'standalone-node');assert.equal(route.runtime,node);assert.equal(route.electron,false)
 assert.equal(calls.length,1);assert.equal(calls[0].exe,node);assert.equal(calls[0].args.at(-1),script);assert.equal(calls[0].opts.cwd,'D:\\鱼的资料');assert.equal(calls[0].opts.shell,false);assert.match(calls[0].args[1],/node:sqlite/)
 for(const key of ['ELECTRON_RUN_AS_NODE','NODE_OPTIONS','NODE_PATH','node_options'])assert.equal(Object.hasOwn(route.env,key),false)
 assert.equal(env.ELECTRON_RUN_AS_NODE,'1');assert.equal(route.env.Path,env.Path)
 const cmd=buildPortableRollbackLauncher(root,'11111111-1111-4111-8111-111111111111',{...route,script})
 const ps=Buffer.from(cmd.match(/-EncodedCommand ([A-Za-z0-9+/=]+)/)[1],'base64').toString('utf16le');assert.ok(ps.includes(node));assert.match(ps,/Remove-Item Env:ELECTRON_RUN_AS_NODE/);assert.doesNotMatch(ps,/DSH NEXT\.exe/)
 const old=resolvePortableDisasterRuntime({...opts,exec:()=>({status:1,stdout:'portable-node-ready'})});assert.equal(old.runtime,runtime);assert.equal(old.source,'host-runtime');assert.equal(old.env.ELECTRON_RUN_AS_NODE,'1')
 assert.equal(resolvePortableDisasterRuntime({...opts,exists:()=>false,exec:()=>assert.fail('no arbitrary PATH lookup')}).runtime,runtime)
 const native=resolvePortableDisasterRuntime({...opts,runtime:node,electron:false,exists:()=>false});assert.equal(native.source,'native-node')
 assert.equal(resolvePortableDisasterRuntime({...opts,platform:'linux',exec:()=>assert.fail('Windows-only probe')}).runtime,runtime)
})

test('portable recovery uses the selected executable but still blocks every remaining DSH PID until genuinely stopped',async()=>{
 const fs=await import('node:fs'),{tmpdir}=await import('node:os'),{join,dirname}=await import('node:path')
 const {createLifeMemoryBackup}=await import('../lib/data-backup.mjs')
 const {portableDisasterPreview,queuePortableDisaster,runPortableDisasterJob,readPortableDisasterJob,inspectPortableDisasterProcesses}=await import('../lib/portable-disaster-queue.mjs')
 const {runtimeProcessesStopped}=await import('../lib/storage-cleanup-queue.mjs')
 const tmp=fs.mkdtempSync(join(tmpdir(),'dsh-independent-worker-')),root=join(tmp,'live'),id='11111111-1111-4111-8111-111111111111'
 try{
  fs.mkdirSync(root);fs.writeFileSync(join(root,'character-identity.json'),JSON.stringify({version:1,id,createdAt:1000}))
  const memory=createLifeMemoryBackup(root),preview=portableDisasterPreview(root,null,memory,'memory');let launched
  const runtime='C:\\Program Files\\nodejs\\node.exe',env={Path:'original'},workerScript='C:\\插件\\tools\\cold-maintenance.mjs'
  const q=queuePortableDisaster({root,memory,scope:'memory',revision:preview.revision,confirmed:true,workerScript,parentPid:91231,resolveRuntime:()=>({runtime,env,source:'standalone-node',electron:false}),spawnImpl:(exe,args,opts)=>{launched={exe,args,opts};return {pid:91232,unref(){}}}})
  assert.equal(launched.exe,runtime);assert.equal(launched.args[0],workerScript);assert.equal(launched.opts.env,env);assert.equal(launched.opts.cwd,dirname(root));assert.equal(launched.opts.shell,false);assert.equal(readPortableDisasterJob(root).workerRuntime,'standalone-node')
  let remaining=91233,pauses=0
  const inspect=()=>inspectPortableDisasterProcesses(root,q.id,{isAlive:()=>false,scan:opts=>runtimeProcessesStopped({...opts,platform:'win32',selfPid:91232,exec:()=>({status:0,stdout:`"node.exe","91232","Console","1"\n"explorer.exe","10","Console","1"${remaining?'\n"DSH NEXT.exe","'+remaining+'","Console","1"':''}`})})})
  const result=await runPortableDisasterJob({root,jobId:q.id,isAlive:()=>false,inspectProcesses:inspect,pause:async()=>{const job=readPortableDisasterJob(root);assert.equal(job.status,'waiting');assert.deepEqual(job.conflictProcesses,[{name:'DSH NEXT.exe',pid:remaining}]);remaining=++pauses===1?91234:0}})
  assert.equal(pauses,2);assert.equal(result.ok,true,JSON.stringify(result));assert.equal(readPortableDisasterJob(root).status,'completed')
 }finally{fs.rmSync(tmp,{recursive:true,force:true})}
})

test('real independent Node child serves the reserved recovery job and safely exits after cancellation', {timeout:20000},async()=>{
 const fs=await import('node:fs'),{tmpdir}=await import('node:os'),{join}=await import('node:path'),{fileURLToPath}=await import('node:url'),{spawn}=await import('node:child_process')
 const {createLifeMemoryBackup}=await import('../lib/data-backup.mjs')
 const {portableDisasterPreview,queuePortableDisaster,cancelPortableDisaster,readPortableDisasterJob}=await import('../lib/portable-disaster-queue.mjs')
 const tmp=fs.mkdtempSync(join(tmpdir(),'dsh-real-independent-worker-')),root=join(tmp,'live'),id='11111111-1111-4111-8111-111111111111'
 let child,closed,q
 try{
  fs.mkdirSync(root);fs.writeFileSync(join(root,'character-identity.json'),JSON.stringify({version:1,id,createdAt:1000}));fs.writeFileSync(join(root,'original.txt'),'keep original')
  const memory=createLifeMemoryBackup(root),preview=portableDisasterPreview(root,null,memory,'memory')
  const env={...process.env};delete env.NODE_OPTIONS;delete env.NODE_PATH;delete env.ELECTRON_RUN_AS_NODE
  q=queuePortableDisaster({root,memory,scope:'memory',revision:preview.revision,confirmed:true,workerScript:fileURLToPath(new URL('../tools/cold-maintenance.mjs',import.meta.url)),parentPid:process.pid,resolveRuntime:()=>({runtime:process.execPath,env,source:'standalone-node',electron:false}),spawnImpl:(exe,args,opts)=>{child=spawn(exe,args,opts);closed=new Promise((resolve,reject)=>{child.once('error',reject);child.once('close',resolve)});return child}})
  child.ref() // production detaches; this test must wait for the actual exit receipt.
  const deadline=Date.now()+10000
  while(Date.now()<deadline){const j=readPortableDisasterJob(root);if(j.conflictProcesses?.some(p=>p.pid===process.pid)&&fs.existsSync(root+'.portable-disaster-control.json'))break;await new Promise(r=>setTimeout(r,50))}
  const waiting=readPortableDisasterJob(root);assert.equal(waiting.workerPid,child.pid);assert.equal(waiting.workerRuntime,'standalone-node');assert.equal(waiting.status,'waiting');assert.ok(waiting.conflictProcesses?.some(p=>p.pid===process.pid))
  const control=JSON.parse(fs.readFileSync(root+'.portable-disaster-control.json','utf8'));const health=await (await fetch(`http://127.0.0.1:${control.port}/${control.nonce}/health`)).json();assert.equal(health.id,q.id)
  const events=JSON.parse(fs.readFileSync(root+'.portable-disaster-events.json','utf8'));assert.equal(events.events.at(-1).workerRuntime,'standalone-node');assert.doesNotMatch(JSON.stringify(events),/NODE_OPTIONS|NODE_PATH|cold-maintenance\.mjs/)
  assert.equal(cancelPortableDisaster(root,q.id).status,'cancelled');assert.equal(await closed,0);assert.equal(readPortableDisasterJob(root).status,'cancelled');assert.equal(fs.readFileSync(join(root,'original.txt'),'utf8'),'keep original')
 }finally{
  if(child&&child.exitCode===null&&child.signalCode===null){try{if(q&&readPortableDisasterJob(root).status==='waiting')cancelPortableDisaster(root,q.id)}catch{};child.kill();await closed.catch(()=>{})}
  fs.rmSync(tmp,{recursive:true,force:true})
 }
})


for(const mode of ['fresh-role','same-role','old-backup','memory-rollback','scope-conflict'])test('A6 cold production restore preserves current choices or migrates only scoped thoughts: '+mode,async()=>{
 const fs=await import('node:fs'),{tmpdir}=await import('node:os'),{join}=await import('node:path')
 const {createLifeMemoryBackup,inspectLifeMemoryBackup}=await import('../lib/data-backup.mjs')
 const {createLifeOpportunities,RETAINED_THOUGHT_BACKUP_FILE}=await import('../lib/life-opportunities.mjs')
 const {restorePortableDisaster,restorePortableMemoryRollback}=await import('../lib/cold-state-snapshot.mjs')
 const tmp=fs.mkdtempSync(join(tmpdir(),'dsh-cold-thought-')),src=join(tmp,'source'),root=join(tmp,'target'),file=join(tmp,'memory.json')
 const id='11111111-1111-4111-8111-111111111111',other='22222222-2222-4222-8222-222222222222',tag='a'.repeat(16),otherTag='b'.repeat(16)
 const put=(base,name,data)=>{const p=join(base,name);fs.mkdirSync(join(p,'..'),{recursive:true});fs.writeFileSync(p,JSON.stringify(data))}
 const thoughtLedger=(base,accountTag=tag)=>createLifeOpportunities({stateDir:base,getCredential:()=>null,getAccountTag:()=>accountTag,now:()=>10000})
 const add=(base,accountTag,text)=>{const l=thoughtLedger(base,accountTag);assert.ok(l.updateThoughts({accountTag,offered:[],updates:[{op:'retain',text}],isCurrent:()=>true}).ok);return l.retainedThoughts(accountTag)}
 try{
  put(src,'character-identity.json',{version:1,id,createdAt:1000})
  put(src,'account-binding.json',{version:1,characterId:id,accounts:[{uid:'123'}]})
  put(src,'accounts/123/life-account-scope.json',{version:1,uid:'123',tag})
  const old=add(src,tag,'备份时还想了解纸飞机')
  const source=thoughtLedger(src)
  const backup=createLifeMemoryBackup(src)
  if(mode==='old-backup'){delete backup.files[RETAINED_THOUGHT_BACKUP_FILE];delete backup.hashes[RETAINED_THOUGHT_BACKUP_FILE]}
  assert.equal(inspectLifeMemoryBackup(backup).retainedThoughtsIncluded,mode!=='old-backup')
  put(tmp,'memory.json',backup)
  put(root,'character-identity.json',{version:1,id:mode==='fresh-role'?other:id,createdAt:mode==='fresh-role'?2000:1000})
  if(mode!=='fresh-role'){
   put(root,'account-binding.json',{version:1,characterId:id,accounts:[{uid:'123'},{uid:'456'}]})
   put(root,'accounts/123/life-account-scope.json',{version:1,uid:'123',tag:mode==='scope-conflict'?'c'.repeat(16):tag})
   put(root,'accounts/456/life-account-scope.json',{version:1,uid:'456',tag:otherTag})
  }
  const current=add(root,tag,'现在我想留意纸张厚度'),currentOther=add(root,otherTag,'另一个作用域现在的想法')
  const currentLedger=thoughtLedger(root)
  if(mode!=='fresh-role')assert.ok(currentLedger.updateThoughts({accountTag:tag,offered:current,updates:[{op:'release',id:current[0].id}],isCurrent:()=>true}).ok)
  const nativeName='life-opportunities/'+tag+'.json',native=JSON.parse(fs.readFileSync(join(root,nativeName),'utf8'))
  native.intentions=[{id:'current-unknown-receipt',status:'review',episodeStatus:'review'}];put(root,nativeName,native)
  const bytes=fs.readFileSync(join(root,nativeName),'utf8')
  const args={root,memory:file,stoppedConfirmed:true,confirm:'OVERWRITE_PORTABLE_DSH_STATE',checkStopped:()=>({ok:true})}
  const run=mode==='memory-rollback'?restorePortableMemoryRollback:restorePortableDisaster
  if(mode==='scope-conflict'){
   assert.throws(()=>run(args),/账号归属.*冲突/)
   assert.equal(fs.readFileSync(join(root,nativeName),'utf8'),bytes);return
  }
  assert.throws(()=>run({...args,progress:s=>{if(s==='verify-live')throw Error('injected thought restore failure')}}),/回退原资料|恢复原资料/)
  assert.equal(fs.readFileSync(join(root,nativeName),'utf8'),bytes)
  const result=run(args);assert.ok(result.ok)
  assert.equal(fs.existsSync(join(root,RETAINED_THOUGHT_BACKUP_FILE)),false)
  assert.deepEqual(thoughtLedger(root).retainedThoughts(tag),mode==='fresh-role'?old:[])
  assert.deepEqual(thoughtLedger(root,otherTag).retainedThoughts(otherTag),mode==='fresh-role'?[]:currentOther)
  if(mode!=='fresh-role')assert.equal(JSON.parse(fs.readFileSync(join(root,'accounts/456/life-account-scope.json'),'utf8')).tag,otherTag)
  if(mode==='memory-rollback')assert.equal(fs.readFileSync(join(root,nativeName),'utf8'),bytes)
  else assert.deepEqual(JSON.parse(fs.readFileSync(join(root,nativeName),'utf8')).intentions,[])
  if(mode==='memory-rollback')assert.equal(fs.existsSync(join(result.safeguardPaths[0],nativeName)),false)
  else assert.equal(fs.readFileSync(join(result.safeguardPaths[0],nativeName),'utf8'),bytes)
  assert.deepEqual(source.retainedThoughts(tag),old)
 }finally{fs.rmSync(tmp,{recursive:true,force:true})}
})
