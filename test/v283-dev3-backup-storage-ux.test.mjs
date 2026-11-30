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
