import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createBackup, validateBackup, restoreBackupFiles } from '../lib/data-backup.mjs'
import { __test as reflectionTest } from '../lib/life-reflection.mjs'

const temp = () => mkdtempSync(join(tmpdir(), 'dafeiyu-dynamic-backup-'))
const put = (dir, rows) => {
  mkdirSync(join(dir, 'life-memory'), {recursive:true})
  writeFileSync(join(dir, 'life-memory/candidates.json'), JSON.stringify({
    version:1, candidates:rows, runs:[], lastReflectionAt:0, lastError:''
  }), 'utf8')
}
const dynamicComment = () => {
  const row=reflectionTest.normalizeCandidate({
    kind:'comment',key:'comment:dynamic:123456789012345:555666777',bvid:'',
    dynamicId:'123456789012345', title:'动态评论带来的真实经历',text:'实际已确认的公开动态评论'
  },Date.parse('2026-11-02T10:00:00Z'))
  assert.ok(row,'动态评论必须能形成反思候选')
  return row
}

test('真实动态评论候选无 BV 时，完整业务备份可导出、验证并恢复，原记录未丢失',()=>{
  const dir=temp(),target=temp()
  try{
    const row=dynamicComment()
    assert.equal(row.bvid,'')
    assert.equal(row.contentType,'dynamic')
    put(dir,[row])
    const backup=createBackup({root:dir,config:{},sqlite:{}})
    assert.equal(validateBackup(backup).integrity,'sha256-verified')
    assert.deepEqual(JSON.parse(backup.files['life-memory/candidates.json']).candidates,[row])
    restoreBackupFiles(target,backup)
    assert.deepEqual(JSON.parse(readFileSync(join(target,'life-memory/candidates.json'),'utf8')).candidates,[row])
  }finally{rmSync(dir,{recursive:true,force:true});rmSync(target,{recursive:true,force:true})}
})

test('视频评论和私人候选的原校验保持兼容',()=>{
  const dir=temp()
  try{
    const video=reflectionTest.normalizeCandidate({kind:'comment',key:'comment:video:good-1',
      bvid:'BV1pXHK6mE6z',title:'视频下的公开评论'})
    assert.ok(video)
    const privateRow={
      id:'c-'+'a'.repeat(18),key:'private:owner-dm:'+'b'.repeat(20),
      kind:'private-social',bvid:'',visibility:'owner-private',subjectUid:'owner',
      status:'pending',memoryIds:[]
    }
    put(dir,[video,privateRow])
    assert.equal(validateBackup(createBackup({root:dir,config:{},sqlite:{}})).integrity,'sha256-verified')
  }finally{rmSync(dir,{recursive:true,force:true})}
})

test('伪造/混用动态与 BV 标识、错误来源类型仍拒绝备份',()=>{
  const dir=temp()
  try{
    const good=dynamicComment()
    const bad=[
      {...good,dynamicId:'000001234567'},
      {...good,dynamicId:123456789012345},
      {...good,dynamicId:'https://t.bilibili.com/123456789012345'},
      {...good,bvid:'BV1pXHK6mE6z'},
      {...good,contentType:'video'},
      {...good,kind:'watch'},
      {...good,kind:'social'},
      {...good,dynamicId:''},
      {...good,bvid:'BVwrong'},
    ]
    for(const row of bad){
      put(dir,[row])
      assert.throws(()=>createBackup({root:dir,config:{},sqlite:{}}),/人生记忆候选备份无效.*来源 ID 不合法/,JSON.stringify(row))
    }
  }finally{rmSync(dir,{recursive:true,force:true})}
})

test('两种备份创建直接可见；单一恢复选择器与四种模式，无重复上传入口',()=>{
  const html=readFileSync(fileURLToPath(new URL('../lib/management-console.html',import.meta.url)),'utf8')
  const section=html.slice(html.indexOf('<section id="panel-backup" hidden>'),html.indexOf('<section id="panel-home" hidden>'))
  assert.match(section,/id="backup-export"[^>]*>立即备份/)
  assert.match(section,/id="backup-directory"/)
  assert.match(section,/<section class="backup-create-card" id="backup-memory-tools">/)
  assert.match(section,/<details class="backup-fold backup-restore-fold" id="backup-recovery-tools">/)
  assert.doesNotMatch(section,/<details[^>]+\sopen(?:\s|>)/)
  for(const id of ['backup-directory-save','backup-directory-status','backup-progress','memory-backup-export',
    'memory-backup-export-status','life-memory-health','life-memory-health-refresh',
    'backup-memory-repair','backup-memory-rollback','backup-disaster-selected','backup-source-clear',
    'backup-import-file','backup-inspect','backup-restore','backup-restore-progress']){
    assert.equal((section.match(new RegExp(`id="${id}"`,'g'))||[]).length,1,`缺少或重复绑定 ${id}`)
  }
  assert.match(section,/id="backup-restore"[^>]+disabled/)
  assert.equal((section.match(/type="file"/g)||[]).length,1)
  assert.doesNotMatch(section,/id="(?:memory-backup-import-file|memory-backup-repair|memory-backup-restore|disaster-open-backup)"/)
  assert.doesNotMatch(section,/id="backup-restore"[^>]+backup-danger-action/)
  assert.ok(section.indexOf('id="memory-backup-export"')<section.indexOf('id="backup-auto-enabled"'))
  assert.ok(section.indexOf('id="backup-list"')<section.indexOf('id="backup-recovery-tools"'))
  assert.match(html,/@media\(prefers-color-scheme:dark\)/)
  assert.match(html,/@media\(max-width:700px\)/)
})

test('备份接口失败时在当前卡片展示原因，不会永远停留“正在保存”',()=>{
  const js=readFileSync(fileURLToPath(new URL('../lib/management-console.js',import.meta.url)),'utf8')
  const exportFlow=js.slice(js.indexOf("$('backup-export').addEventListener"),js.indexOf("$('memory-backup-export').addEventListener"))
  assert.match(exportFlow,/catch\(e\)\{[\s\S]*?backup-progress.*?备份未完成/)
  const memoryFlow=js.slice(js.indexOf("$('memory-backup-export').addEventListener"),js.indexOf("const localBackupDate="))
  assert.match(memoryFlow,/catch\(e\)\{[\s\S]*?memory-backup-export-status.*?专项备份未完成/)
  assert.match(exportFlow,/finally\{button\.disabled=false\}/)
  assert.match(memoryFlow,/finally\{button\.disabled=false\}/)
})

 test('恢复预览不制造不可选复选框；零安全项可关闭；真实修复候选进入记忆入口',async()=>{
  const {runInNewContext}=await import('node:vm')
  const source=readFileSync(new URL('../lib/management-console.js',import.meta.url),'utf8');const code=source.slice(source.indexOf('  const showBackupRestorePreview='),source.indexOf("  const toggleBackupSourceActions="))
  function fixture(){
    function el(tag,text=''){const events=new Map();return {tag,textContent:text,children:[],dataset:{},hidden:false,disabled:false,open:false,append(...x){this.children.push(...x)},prepend(...x){this.children.unshift(...x)},replaceChildren(...x){this.children=x},addEventListener(k,fn){events.set(k,fn)},removeEventListener(k){events.delete(k)},click(){events.get('click')?.()},close(value){this.open=false;this.returnValue=value;events.get('close')?.()},focus(){}}}
    const nodes=new Map(),$=id=>{if(!nodes.has(id))nodes.set(id,el('div'));return nodes.get(id)}
    const open=runInNewContext(code+'\nshowBackupRestorePreview',{$,node:el,localBackupDate:()=>'',previewValue:String,renderBackupMemoryComparison(){},showStyledDialog(d){d.open=true},switchTab(){}})
    const flat=x=>[x,...x.children.flatMap(flat)];return {open,$,flat}
  }
  const blocked={id:'protected',title:'权限',available:false,rows:[{label:'总开关',protected:true}],files:[]};
  for(const memory of [{},{missingEpisodes:1,repairable:0}]){const {open,$,flat}=fixture();const p=open({preview:{groups:[blocked],memory}});assert.equal($('backup-restore-accept').hidden,true);assert.equal(flat($('backup-restore-groups')).filter(x=>x.tag==='input').length,0);if(memory.missingEpisodes){flat($('backup-restore-notice')).find(x=>x.textContent==='核验并修复缺失记忆').click();assert.equal(await p,'memory-repair')}else{$('backup-restore-cancel').click();assert.equal(await p,null)}}
  const {open,$,flat}=fixture(),p=open({preview:{groups:[{id:'prefs',title:'普通设置',available:true,rows:[],files:[]}],memory:{}}});assert.equal($('backup-restore-accept').hidden,false);assert.equal($('backup-restore-accept').disabled,true);flat($('backup-restore-groups')).find(x=>x.textContent==='全选可恢复项').click();assert.equal($('backup-restore-accept').disabled,false);$('backup-restore-accept').click();assert.deepEqual(Array.from(await p),['prefs'])
 })


test('统一选择器以实际校验类型展示操作，旧异步结果不得替换当前选择',async()=>{
  const {runInNewContext}=await import('node:vm')
  const js=readFileSync(new URL('../lib/management-console.js',import.meta.url),'utf8')
  const code=js.slice(js.indexOf('  const backupMissingCore='),js.indexOf("  $('backup-source-clear').addEventListener"))
  function el(){return {textContent:'',dataset:{},hidden:false,disabled:false,value:'',open:false,scrollIntoView(){},focus(){}}}
  const nodes=new Map(),$=id=>{if(!nodes.has(id))nodes.set(id,el());return nodes.get(id)}
  const context={$: $,mobileViewOnly:false,localBackupDate:String,message(){}}
  const api=runInNewContext('let selectedBackup=null,backupSourceGeneration=0,backupRestoreBusy=false;'+code+';({selectBackupSource,clearBackupSource,current:()=>selectedBackup})',context)
  const business={kind:'business',name:'business',summary:{integrity:'sha256-verified',count:2,configKeys:4,databases:1}}
  const memory={kind:'memory',name:'memory',summary:{integrity:'sha256-verified',count:3,archiveMonths:2}}
  let settle;const earlier=api.selectBackupSource(()=>new Promise(r=>settle=r))
  await api.selectBackupSource(async()=>memory,{fromLibrary:true});settle(business);await earlier
  assert.equal(api.current(),memory);assert.equal($('backup-business-mode').hidden,true);assert.equal($('backup-restore').disabled,true)
  assert.equal($('backup-memory-repair').disabled,false);assert.equal($('backup-memory-rollback').disabled,false);assert.equal($('backup-disaster-selected').disabled,false)
  assert.equal($('backup-recovery-tools').open,true);assert.match($('backup-inspect').textContent,/独立人生记忆备份/)
  assert.match($('backup-inspect').textContent,/旧备份未包含保留想法/);assert.match($('backup-inspect').textContent,/不会清空同角色现存想法/)
  for(const n of [0,2]){
    await api.selectBackupSource(async()=>({...memory,summary:{...memory.summary,retainedThoughtsIncluded:true,retainedThoughtsCount:n}}))
    assert.ok($('backup-inspect').textContent.includes('包含备份当时的保留想法（'+n+' 条）'))
    assert.match($('backup-inspect').textContent,/无法知悉备份后的放下或修订/)
    assert.equal($('backup-memory-rollback').disabled,false);assert.equal($('backup-disaster-selected').disabled,false)
  }

  await api.selectBackupSource(async()=>business);assert.equal($('backup-business-mode').hidden,false);assert.equal($('backup-restore').disabled,false)
  const partial={...business,summary:{...business.summary,memoryCore:{episodic:true,longTerm:false}}};
  await api.selectBackupSource(async()=>partial);assert.equal($('backup-memory-rollback').disabled,false);assert.equal($('backup-memory-repair').disabled,false);assert.equal($('backup-restore').disabled,false);assert.match($('backup-inspect').textContent,/完整性通过不等于完整人生记忆/);assert.match($('backup-rollback-scope-note').textContent,/清空当前内置长期记忆/);
  await api.selectBackupSource(async()=>({...business,summary:{...business.summary,memoryCore:{episodic:false,longTerm:true}}}));assert.equal($('backup-memory-repair').disabled,true);assert.equal($('backup-memory-rollback').disabled,true);
  await api.selectBackupSource(async()=>({...business,summary:{...business.summary,memoryCore:{episodic:true,longTerm:true}}}));assert.equal($('backup-memory-rollback').disabled,false);assert.equal($('backup-memory-repair').disabled,false);
  api.clearBackupSource();assert.equal(api.current(),null);assert.equal($('backup-disaster-selected').disabled,true)
  await assert.rejects(api.selectBackupSource(async()=>{throw Error('hash invalid')}),/hash invalid/);assert.equal(api.current(),null);assert.match($('backup-inspect').textContent,/核验未通过/)
})

test('rollback confirmation renders the verified scope as rows, explicitly warns of clearing and does not leak content into other confirms',async()=>{
 const {runInNewContext}=await import('node:vm')
 const js=readFileSync(new URL('../lib/management-console.js',import.meta.url),'utf8')
 const html=readFileSync(new URL('../lib/management-console.html',import.meta.url),'utf8')
 assert.match(html,/id="action-confirm-content" hidden/)
 const confirm=js.slice(js.indexOf('  const confirmAction='),js.indexOf('  const inputAction='))
 const rollback=js.slice(js.indexOf('  const memoryRollbackContent='),js.indexOf("  $('backup-memory-rollback').addEventListener"))
 function el(tag,text='',className=''){
  const events=new Map(),classes=new Set(className.split(' '))
  return {tag,textContent:text,children:[],hidden:false,open:false,classList:{toggle(k,v){if(v)classes.add(k);else classes.delete(k)},contains(k){return classes.has(k)}},append(...x){this.children.push(...x)},replaceChildren(...x){this.children=x},addEventListener(k,fn){events.set(k,fn)},removeEventListener(k){events.delete(k)},click(){events.get('click')?.()},close(value){this.open=false;this.returnValue=value;events.get('close')?.()},focus(){}}
 }
 const nodes=new Map(),$=id=>{if(!nodes.has(id))nodes.set(id,el('div'));return nodes.get(id)}
 const {confirmAction,memoryRollbackContent}=runInNewContext(confirm+rollback+'\n;({confirmAction,memoryRollbackContent})',{$,node:el,localBackupDate:()=> '2026/12/9 17:06:01',showStyledDialog(d){d.open=true}})
 const flat=x=>[x,...x.children.flatMap(flat)]
 const body=memoryRollbackContent({createdAt:1,clearMissingLongTerm:true})
 assert.equal(flat(body).filter(x=>x.classList.contains('memory-rollback-row')).length,4)
 assert.ok(flat(body).some(x=>x.classList.contains('rollback-warning')))
 assert.ok(flat(body).some(x=>x.textContent.includes('含旧会话记忆文件')))
 let pending=confirmAction({title:'回退人生记忆至备份状态？',content:body,danger:true})
 assert.equal($('action-confirm-description').hidden,true);assert.equal($('action-confirm-content').hidden,false)
 $('action-confirm-cancel').click();assert.equal(await pending,false)
 pending=confirmAction({description:'普通操作'});assert.equal($('action-confirm-content').children.length,0);assert.equal($('action-confirm-content').hidden,true);assert.equal($('action-confirm-description').hidden,false)
 $('action-confirm-accept').click();assert.equal(await pending,true)
 assert.equal(flat(memoryRollbackContent({clearMissingLongTerm:false})).some(x=>x.classList.contains('rollback-warning')),false)
})
