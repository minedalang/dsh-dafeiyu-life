import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {Readable} from 'node:stream'
import {apply} from './helpers/ready-host.mjs'
import {manualGuardFixture} from './helpers/manual-tool-guard-fixture.mjs'

test('主 Session 注册单条手动点赞工具，并要求真实 BV、总开关、登录与每日额度',async()=>{
  const home=mkdtempSync(join(tmpdir(),'dafeiyu-v2493-like-'))
  const registered=[];let route
  const ctx={
    get(key){return key==='dshHomePath'?(...parts)=>join(home,...parts):undefined},
    logger:{info(){},warn(){}},
    tools:{register(spec){registered.push(spec);return spec}},
    connection:{requestRejection(){},admit(){return {peer:{principal:{kind:'owner'}}}}},webServer:{register(spec){route=spec;return {dispose(){}}}},
    effect(callback){return callback()},settings:{describe(){return []}},slots:{inject(){},register(){}},
  }
  try{
    apply(ctx,{})
    const spec=registered.find(x=>x?.name==='bili_video_like')
    assert.ok(spec,'主 Session 应注册 bili_video_like')
    assert.match(spec.description,/主人明确要求/)
    const paused=await spec.execute({bvid:'not-a-bv'});assert.equal(paused.ok,false);assert.match(paused.error,/总开关已关闭/)
    const isolated=manualGuardFixture('bili_video_like')
    const invalid=await isolated.execute({bvid:'not-a-bv'})
    assert.equal(invalid.ok,false);assert.match(invalid.error,/BV/)
    // A valid BV without explicit owner confirmation is blocked before any action.
    const noConfirm=await isolated.execute({bvid:'BV1pXHK6mE6z'})
    assert.equal(noConfirm.ok,false);assert.equal(noConfirm.needsConfirmation,true)
    // Losing credentials invalidates First Start, so no manually authorized action runs.
    rmSync(join(home,'bili-duty','bili_credential.json'))
    const noLogin=await spec.execute({bvid:'BV1pXHK6mE6z',confirm:true})
    assert.equal(noLogin.ok,false);assert.match(noLogin.error,/快速设置|首次设置|未登录|总开关已关闭/)
    const loginGuard=await manualGuardFixture('bili_video_like',{loggedIn:false}).execute({bvid:'BV1pXHK6mE6z',confirm:true});assert.match(loginGuard.error,/尚未登录/)
    const quotaGuard=await manualGuardFixture('bili_video_like',{quota:0}).execute({bvid:'BV1pXHK6mE6z',confirm:true});assert.match(quotaGuard.error,/上限为 0/)
    const index=readFileSync(new URL('../index.js',import.meta.url),'utf8')
    const py=readFileSync(new URL('../vendor/bilibili-mcp/mcp_server.py',import.meta.url),'utf8')
    assert.match(index,/call\('bili_video_like_manual'/)
    assert.match(py,/async def bili_video_like_manual/)
    assert.match(index,/BILI_SESSION_MANUAL_LIKE_ENABLED: '1'/)
    assert.match(index,/Number\(cfg\.autoVideoLikeDailyLimit\) <= 0/)
  }finally{rmSync(home,{recursive:true,force:true})}
})

test('自动刷视频的 MCP 白名单仍不开放主 Session 手动点赞工具',async()=>{
  const index=readFileSync(new URL('../index.js',import.meta.url),'utf8')
  const {registeredLifeWrites}=await import('../lib/life-agent-read-runtime.mjs')
  const writes=registeredLifeWrites('episode')
  assert.equal(writes.some(row=>row.executorTool==='bili_video_like_manual'),false)
  assert.equal(writes.find(row=>row.action==='like_video')?.executorTool,'bili_video_like')
  assert.match(index,/like_video:cfg\.autoVideoLike===true&&Number\(cfg\.autoVideoLikeDailyLimit\)>0/)
})
