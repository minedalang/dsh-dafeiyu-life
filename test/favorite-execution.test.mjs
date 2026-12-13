import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const root=new URL('../',import.meta.url)
const js=readFileSync(new URL('index.js',root),'utf8')
const py=readFileSync(new URL('vendor/bilibili-mcp/mcp_server.py',root),'utf8')
const ui=readFileSync(new URL('client.js',root),'utf8')
test('自动收藏不再逐条批量执行；旧接口安全拒绝',()=>{
  assert.doesNotMatch(js,/favToday\('auto'\)/)
  assert.match(js,/整轮批量收藏已经取消/)
  assert.doesNotMatch(ui,/补收藏今天的/)
})
test('现行 Episode 菜单仅提供已授权的点赞收藏，注册表不等于执行许可',async()=>{
  const {lifeWriteKinds}=await import('../lib/life-continuation.mjs')
  const {registeredLifeWrite}=await import('../lib/life-agent-read-runtime.mjs')
  const evidence={ok:true,bvid:'BV1234567890',title:'已核实作品'}
  assert.equal(registeredLifeWrite('episode','like_video').executorTool,'bili_video_like')
  assert.equal(registeredLifeWrite('episode','collect_video').executorTool,'bili_video_collect')
  assert.equal(registeredLifeWrite('main-session','like_video'),null)
  assert.deepEqual(lifeWriteKinds({autoVideoLike:true,autoVideoLikeDailyLimit:1,autoVideoCollect:false},evidence),['like_video'])
  assert.deepEqual(lifeWriteKinds({autoVideoLike:true,autoVideoLikeDailyLimit:0,autoVideoCollect:true},evidence),['collect_video'])
  assert.deepEqual(lifeWriteKinds({autoVideoLike:true,autoVideoLikeDailyLimit:1,autoVideoCollect:true},{ok:false}),[])
  assert.match(js,/like_video:cfg.autoVideoLike===true&&Number\(cfg.autoVideoLikeDailyLimit\)>0/)
  assert.match(js,/collect_video:cfg.autoVideoCollect===true/)
  assert.match(py,/_selected_for_reaction/)
  assert.match(py,/create_video_favorite_list/)
  assert.match(py,/private=_favorite_new_private\(visibility\) if automatic else True/)
})
