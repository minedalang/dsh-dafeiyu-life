// Offline integration check. No live account, platform request or paid model.
// Run with two absolute interpreter paths, desktop first, then the DSHM fixture.
import assert from 'node:assert/strict'
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {isAbsolute,join} from 'node:path'
import {tmpdir} from 'node:os'
import {fileURLToPath} from 'node:url'
import {ensureHomeFiles} from '../lib/state.mjs'
import {execFileSync} from 'node:child_process'
import {creatorSnapshot} from '../lib/dshm-video-ledger.mjs'
import {McpClient} from '../lib/mcp.mjs'
import {dshmWorkerEnv,mainMcpCatalog,probeDshmModules} from '../lib/dshm-runtime.mjs'
import {mobileWatchSnapshot,markMobileWatch} from '../lib/dshm-video-ledger.mjs'
import {verifyVisionPythonCacheRoute} from '../lib/storage-vision-runtime-check.mjs'

const root=fileURLToPath(new URL('../',import.meta.url))
const [desktop,host]=process.argv.slice(2)
assert.ok(desktop&&host&&isAbsolute(desktop)&&isAbsolute(host),'Provide two absolute Python paths')
const bvid='BV1ab411c7mD',uid='41001',title='海边的一天'
const pick={bvid,title,status:'挑中'}
const watch={bvid,title,expected_account:uid,observation_id:'f'.repeat(32),observation_kind:'focus'}
async function compare(command,mobile){
  const home=mkdtempSync(join(tmpdir(),'life-compare-'))
  const env={...process.env,BILI_DUTY_HOME:home,DSH_MEDIA_CACHE_HOME:home,BILI_JS_MCP_ADAPTER:'1',
    BILI_DUTY_AUTO_COMMENT_REVIEW:'0',BILI_MCP_TOOLS:'',BILI_DUTY_VIDEO_PICK_FLOW:'0',
    BILI_DSHM_INTERNAL_STDIO:'0',BILI_SESSION_MANUAL_ACTIONS_ENABLED:'1',PYTHONDONTWRITEBYTECODE:'1',
    BILI_SESSION_INTEGRATION_MODE:'',BILI_SESSION_INTEGRATION_REVISION:''}
  const start=tools=>new McpClient({command,args:[join(home,'mcp_server.py')],cwd:home,
    env:{...(mobile?dshmWorkerEnv(command,env):env),BILI_MCP_TOOLS:tools}})
  let client=start('')
  try{
    ensureHomeFiles(root,home)
    writeFileSync(join(home,'bili_credential.json'),JSON.stringify({dedeuserid:uid}))
    if(mobile){
      assert.equal(probeDshmModules(host,{cwd:home,env}).ok,true)
      const original=Object.getOwnPropertyDescriptor(process,'platform')
      try{
        Object.defineProperty(process,'platform',{value:'ohos',configurable:true})
        assert.equal((await verifyVisionPythonCacheRoute({root:home,python:host,env})).ok,true)
      }finally{Object.defineProperty(process,'platform',original)}
    }
    assert.deepEqual((await client.listToolNames()).sort(),[...mainMcpCatalog].sort())
    const [first,second]=await Promise.all([client.call('bili_video_zones'),client.call('bili_video_zones')])
    assert.deepEqual(first,second)
    const selected=await client.call('bili_ledger_mark',pick)
    assert.equal(selected.recorded_selection,true)
    const again=await client.call('bili_ledger_mark',pick)
    assert.equal(again.recorded_selection,false)
    const observed=await client.call('bili_session_watch_mark',watch)
    assert.equal(observed.recorded,true)
    assert.equal((await client.call('bili_session_watch_mark',{...watch,expected_account:'99'})).ok,false)
    const nodeMark=(tool,args)=>markMobileWatch({home,uid,tool,args,check(){}})
    assert.deepEqual(nodeMark('bili_ledger_mark',pick),again)
    assert.deepEqual(nodeMark('bili_session_watch_mark',watch),observed)
    assert.equal(mobileWatchSnapshot({home,uid,includeOwnerWatches:true}).ownerWatches[0].observationKind,'focus')
    assert.deepEqual(mobileWatchSnapshot({home,uid:'99'}).rows,[])
    const creator=creatorSnapshot({home,uid,bvid,target:'42002',track:true,current:'following',check(){}})
    const pythonSnapshot=execFileSync(command,['-B','-c',`
import json, mcp_server as server
server._single_creator_relation = lambda cred, target: 2
print(json.dumps(server._creator_encounter_snapshot('41001',42002,'BV1ab411c7mD',server.get_cred(),track=True)))
`],{cwd:home,encoding:'utf8',timeout:25000,env:mobile?dshmWorkerEnv(command,env):env})
    assert.deepEqual(JSON.parse(pythonSnapshot),creator)
    await client.stopAndWait()
    client=start('bili_video_zones')
    assert.deepEqual(await client.listToolNames(),['bili_video_zones'])
    await assert.rejects(client.call('bili_ledger_mark',pick))
    assert.deepEqual(await client.call('bili_video_zones'),first)
    return {first,selected,again,observed}
  }finally{
    await client.stopAndWait()
    rmSync(home,{recursive:true,force:true})
  }
}
assert.deepEqual(await compare(desktop,false),await compare(host,true))
console.log('Desktop SDK / DSHM private stdio / Node ledger matched. Scoped catalog and cache writer passed.')
