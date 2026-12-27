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
