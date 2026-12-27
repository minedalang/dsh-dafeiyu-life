import test from 'node:test'
import assert from 'node:assert/strict'
import {createEmotionalState} from '../lib/emotional-state.mjs'
import {createBackup,validateBackup} from '../lib/data-backup.mjs'
import {saveAutomaticBackup,listBackupFiles,inspectBackupInDirectory} from '../lib/backup-rotation.mjs'
import {mkdtempSync,rmSync,readFileSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'

test('#34 主会话情绪可创建和回读每日备份，未知来源仍拒绝',t=>{
  const root=mkdtempSync(join(tmpdir(),'fish-emotion-backup-'))
  t.after(()=>rmSync(root,{force:true,recursive:true}))
  const state=createEmotionalState({dataDir:root})
  const build=()=>createBackup({root,config:{masterEnabled:true}})
  const path='life-memory/emotional-state.json'
  assert.equal(state.update({source:'main-session',mood:'warm',intensity:2}).ok,true)
  const backup=build()
  assert.equal(JSON.parse(backup.files[path]).history[0].source,'main-session')
  assert.equal(validateBackup(backup).integrity,'sha256-verified')
  assert.equal(saveAutomaticBackup(root,backup).created,true)
  const [saved]=listBackupFiles(root)
  assert.equal(inspectBackupInDirectory(root,saved.name).summary.integrity,'sha256-verified')
  const file=join(root,path),bad=JSON.parse(readFileSync(file,'utf8'))
  bad.history[0].source='not-a-real-channel'
  writeFileSync(file,JSON.stringify(bad))
  assert.throws(build,/情绪历史不合法/)
  assert.equal(inspectBackupInDirectory(root,saved.name).summary.integrity,'sha256-verified')
})

test('所有现有情绪来源经过写入、导出及回读保持一致',t=>{
  const root=mkdtempSync(join(tmpdir(),'fish-emotion-sources-'))
  t.after(()=>rmSync(root,{force:true,recursive:true}))
  const state=createEmotionalState({dataDir:root})
  const sources=['dm','comment','life-reflection','social-reflection','main-session','video-model','owner-reset']
  for(const source of sources.slice(0,-1))assert.ok(state.update({source,mood:'warm'}).ok)
  assert.equal(state.update({source:'owner-reset',mood:'warm'}).ok,false)
  state.reset()
  assert.equal(state.update({source:'future-source',mood:'warm'}).ok,false)
  const backup=createBackup({root,config:{masterEnabled:true}})
  assert.equal(validateBackup(backup).integrity,'sha256-verified')
  const history=JSON.parse(backup.files['life-memory/emotional-state.json']).history
  assert.deepEqual(history.map(r=>r.source),sources)
})
