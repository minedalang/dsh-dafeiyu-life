import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,readFileSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createDmLifeInbox} from '../lib/dm-life-inbox.mjs'


test('历史边界不明的续办项进入人工复核，未知发送事务保持冻结',async t=>{
 const home=mkdtempSync(join(tmpdir(),'dm-life-quarantine-'));t.after(()=>rmSync(home,{recursive:true,force:true}))
 writeFileSync(join(home,'dm-life-inbox.json'),JSON.stringify({version:1,rows:[
  {uid:'2',id:'old',sourceAt:1799990000000,at:1800000000000,status:'technical-deferred',retryAt:0,attempts:3},
  {uid:'2',id:'unknown-send',sourceAt:1799991000000,at:1800000000000,status:'send-unknown',retryAt:0,attempts:1},
 ]}))
 const inbox=createDmLifeInbox({dataDir:home,now:()=>1800000000000})
 assert.equal(inbox.quarantineHistorical('2','old'),true)
 assert.equal(inbox.quarantineHistorical('2','unknown-send'),false)
 assert.equal(inbox.due(10).length,0)
 const rows=inbox.entries()
 assert.equal(rows.find(r=>r.id==='old').status,'review-required')
 assert.equal(rows.find(r=>r.id==='unknown-send').status,'send-unknown')
 const restored=createDmLifeInbox({dataDir:home,now:()=>1800000000000})
 assert.equal(restored.due(10).length,0)
})
