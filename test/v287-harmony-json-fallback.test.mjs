import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {spawnSync} from 'node:child_process'
import {episodicStartupReceipt} from '../lib/episodic-startup.mjs'

test('HarmonyOS-style host without node:sqlite keeps a valid JSON authority usable',t=>{
 const root=mkdtempSync(join(tmpdir(),'dsh-harmony-json-'));t.after(()=>rmSync(root,{recursive:true,force:true}))
 const dir=join(root,'life-memory'),file=join(dir,'episodic.json')
 mkdirSync(dir,{recursive:true})
 const snapshot={version:1,episodes:[],archiveKeys:[],updatedAt:0}
 writeFileSync(file,JSON.stringify(snapshot))
 const startup=new URL('../lib/episodic-startup.mjs',import.meta.url).href
 const leaseUrl=new URL('../lib/durable-file-lock.mjs',import.meta.url).href
 const source=`import {runEpisodicStartup} from ${JSON.stringify(startup)};import {reserveDurableInstanceLease} from ${JSON.stringify(leaseUrl)};const root=process.argv[1],lease=reserveDurableInstanceLease(root+'.instance.lock');try{console.log(JSON.stringify(runEpisodicStartup({bootRoot:root,dataDir:root,isCurrent:lease.isCurrent,activate:true})))}finally{lease()}`
 const child=spawnSync(process.execPath,['--no-experimental-sqlite','--input-type=module','-e',source,root],{encoding:'utf8'})
 assert.equal(child.status,0,child.stderr)
 const result=JSON.parse(child.stdout)
 assert.equal(result.ok,true)
 assert.equal(result.authority,'json')
 assert.equal(result.compatibility,'legacy-json')
 assert.equal(result.reason,'SQLITE_RUNTIME_UNAVAILABLE')
 assert.deepEqual(JSON.parse(readFileSync(file,'utf8')),snapshot)
 const receipt=episodicStartupReceipt(result)
 assert.equal(receipt.state,'legacy-retained')
 assert.match(receipt.title,/兼容 JSON/)
})
