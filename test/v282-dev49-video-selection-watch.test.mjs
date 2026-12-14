import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {summarizeVideoFunnel} from '../lib/video-round-funnel.mjs'
const read=name=>readFileSync(new URL('../'+name,import.meta.url),'utf8')
const BV='BV1234567890'

test('native Episode exposes metadata candidates before a separate voluntary observation',()=>{
  const source=read('index.js')
  const menu=read('lib/life-continuation.mjs'),planner=read('lib/autonomous-planner.mjs')
  assert.match(menu,/action:'inspect_exploration',id:intention.id,videos:permitted/)
  assert.match(menu,/intention.selectedBvid&&BV.test\(intention.selectedBvid\)&&clean\(intention.selectedTitle\)/)
  assert.match(menu,/action:'observe_video',id:intention.id,bvid:intention.selectedBvid/)
  assert.match(planner,/selection=await recordLifeVideoSelection\(/)
  assert.match(planner,/return executeLifeVideoObservation\(/)
  assert.match(source,/recordLifeVideoSelection:markLifeEpisodeSelected/)
})
test('only scoped observation actions are visible for native Episode; raw tools stay internal',async()=>{
  const source=read('index.js'), py=read('vendor/bilibili-mcp/mcp_server.py')
  const {registeredLifeTools}=await import('../lib/life-agent-read-runtime.mjs')
  const actions=registeredLifeTools('episode').map(x=>x.action)
  assert.ok(actions.includes('observe_video')&&actions.includes('focus_video'))
  for(const raw of ['bili_subtitle','bili_transcribe_safe','bili_preview_vision','bili_watch_video'])assert.equal(actions.includes(raw),false)
  assert.match(py,/_VIDEO_PICK_INTERNAL_TOOLS = frozenset/)
  assert.match(py,/fn\.__name__ in _VIDEO_PICK_INTERNAL_TOOLS/)
  assert.match(py,/fn\.__name__ in _VIDEO_PICK_POST_SELECTION_READS/)
  assert.match(py,/not _selected_in_current_video_round/)
  assert.match(py,/async def bili_watch_video\(bvid: str, view_depth: str = 'standard'\)/)
  assert.match(py,/await asyncio\.gather\(read_speech\(\), read_visual\(\)\)/)
  assert.doesNotMatch(source,/\+ `👀[^`]*先读 bili_subtitle/)
})
test('one bundled tool receipt projects actual visual, subtitle and failures without claiming watching',()=>{
  const items=[
    {tool:'bili_video_info',ok:true,bvid:BV,stat:{view:10000,like:100,reply:30}},
    {tool:'bili_ledger_mark',ok:true,bvid:BV,status:'picked',recorded:true},
    {tool:'bili_watch_video',ok:true,bvid:BV,speech:true,subtitle:true,visualAttempted:true,visual:false},
    {tool:'bili_watch_video',ok:true,bvid:'BVaaaaaaaaaa',speech:false,subtitle:false,visualAttempted:true,visual:true},
    {tool:'bili_watch_video',ok:false,bvid:'BVbbbbbbbbbb',speech:false,visualAttempted:true,visual:false}
  ]
  const f=summarizeVideoFunnel(items,{views:1000,likes:10,replies:3})
  assert.equal(f.selected,1)
  assert.equal(f.contentRead,1)
  assert.equal(f.subtitleRead,1)
  assert.equal(f.visualAttempted,3)
  assert.equal(f.visualVerified,1)
  assert.equal(f.toolErrors,1)
  assert.equal(f.rows.find(x=>x.bvid==='BVbbbbbbbbbb').visualVerified,false)
})

test('committed selection survives cancelled review without claiming visual evidence',()=>{
  const f=summarizeVideoFunnel([
    {tool:'bili_ledger_mark',bvid:BV,ok:true,status:'picked',recorded:true},
    {tool:'bili_ledger_mark',bvid:BV,ok:false,status:'picked',cancelled:true},
    {tool:'bili_watch_video',bvid:BV,ok:false,cancelled:true}
  ])
  assert.equal(f.selected,1);assert.equal(f.toolErrors,2);assert.equal(f.toolCancelled,2);assert.equal(f.visualVerified,0)
})

test('video agent charter cannot pre-load subtitles, ASR, comments or raw vision before pick',()=>{
  const charter=read('prompts/duty.md')
  assert.match(charter,/挑视频仍是一轮模型决策/)
  assert.match(charter,/入选前不要索取字幕、ASR、画面或评论正文/)
  assert.match(charter,/统一调用 `bili_watch_video/)
  assert.doesNotMatch(charter,/入选前[^\n]*至少读取到足够的字幕/)
})

test('README current release features natural video watching, not a separate selection step',()=>{
  const readme=read('README.md'),changelog=read('CHANGELOG.md'),packageInfo=JSON.parse(read('package.json'))
  assert.match(packageInfo.version,/^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-(?:dev|rc)\.[1-9]\d*)?$/)
  assert.match(read('docs/近期版本新功能.md'),/## 🆕 2\.8\.2 视频感知体验优化[\s\S]*优化鱼鱼看视频的行为/)
  assert.match(readme,/鱼鱼自主挑选视频，一次决定看不看/)
  assert.match(changelog,/2\.8\.2-dev\.49 · 优化鱼鱼看视频的行为/)
})
