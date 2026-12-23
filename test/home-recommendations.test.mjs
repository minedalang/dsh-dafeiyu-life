import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
const src=(file)=>readFileSync(new URL('../'+file,import.meta.url),'utf8')

test('homepage recommendations are independent opt-in source and enabled by default',()=>{
 const server=src('index.js')
 assert.match(server,/homeRecommendationsEnabled: z\.boolean\(\)\.default\(true\)/)
 assert.match(server,/homeRecommendationsEnabled: true, keywords:/)
 assert.match(server,/const readLifeHome=async[\s\S]*?cfg.homeRecommendationsEnabled!==true[\s\S]*?call\('bili_home_recommendations'/)
 assert.match(server,/bili_home_recommendations/ )
 assert.match(server,/openLifeHomeEpisode\(\{isCurrent:current,read:\(\)=>readLifeHome\(scopeBefore,current\)/)
 assert.match(server,/classifyReadException\(error\)/)
 assert.match(server,/classifyReadFailure\(data\)/)
})
test('原生首页为空或失败时不自动转关键词搜索；Life 后续独立选择',async()=>{
 const code=src('index.js'),planner=src('lib/autonomous-planner.mjs')
 assert.match(code,/if\(entryMode==='home'&&nativeHomeModel\)/)
 assert.match(planner,/action:'browse_home'/)
 assert.match(planner,/search_public_topic/)
 const {openLifeHomeEpisode}=await import('../lib/life-home-feed-evidence.mjs')
 let reads=0,begins=0
 const input={isCurrent:()=>true,readId:'test-home',begin:()=>{begins++;throw Error('不得创建虚构 Episode')}}
 assert.deepEqual(await openLifeHomeEpisode({...input,read:async()=>{reads++;return {ok:true,verified:true,videos:[]}}}),{started:true,homeStatus:'empty'})
 assert.deepEqual(await openLifeHomeEpisode({...input,read:async()=>{reads++;return {ok:false}}}),{started:false,reason:'adapter-error'})
 assert.equal(reads,2);assert.equal(begins,0)
})
test('Python server limits the independent child to one round; long-lived JS host uses its parent reservation',()=>{
 const server=src('vendor/bilibili-mcp/mcp_server.py')
 const helper=src('vendor/bilibili-mcp/home_recommendations.py')
 assert.match(server,/_HOME_RECOMMEND_REQUESTED = True/)
 assert.match(server,/native_host = os\.environ\.get\('BILI_JS_MCP_ADAPTER'\) == '1' and not _ALLOWED/)
 assert.match(server,/if not native_host:[\s\S]*?_HOME_RECOMMEND_REQUESTED = True/)
 assert.match(server,/verified JS parent's exact reservation and shared read budget/)
 assert.match(server,/get_home_recommendations/)
 assert.match(helper,/max_count=12/)
 assert.match(helper,/class _NoRedirect/)
 assert.match(helper,/goto'/)
})
test('settings UI contains homepage recommendations toggle in selection section',()=>{
 const ui=src('lib/management-console.html'),controller=src('lib/management-console.js')
 assert.match(ui,/bili-home-recommend/)
 assert.match(controller,/homeRecommendationsEnabled/)
 assert.match(ui,/允许独立的首页漫游/)
})
test('AI vision and mention history guardrails still present',()=>{
 const ui=src('lib/management-console.js'),server=src('vendor/bilibili-mcp/mcp_server.py')
 assert.match(ui,/mention-diagnostics/)
 assert.match(ui,/slice\(0,12\)/)
 assert.doesNotMatch(server,/_VISION_PER_RUN_LIMIT\s*=/)
})

test('homepage failure diagnostic is projected into Life trace and UI',()=>{
 const planner=src('lib/autonomous-planner.mjs'),ui=src('lib/management-console.js')
 assert.match(planner,/safe\.has\(launched\?\.diagnosticCode\)\?launched\.diagnosticCode/)
 assert.match(ui,/home-round-limit/)
 assert.match(ui,/episode-admission-failed/)
})

test('homepage failure receipt preserves only a closed diagnostic category',async()=>{
 const planner=src('lib/autonomous-planner.mjs'),ui=src('lib/management-console.js')
 const {openLifeHomeEpisode}=await import('../lib/life-home-feed-evidence.mjs')
 const args={isCurrent:()=>true,readId:'a'.repeat(24)}
 assert.deepEqual(await openLifeHomeEpisode({...args,read:async()=>({ok:false,diagnosticCode:'home-round-limit',error:'private UID 123'})}),
  {started:false,reason:'home-round-limit',diagnosticCode:'home-round-limit'})
 assert.deepEqual(await openLifeHomeEpisode({...args,read:async()=>({ok:false,diagnosticCode:'private UID 123'})}),
  {started:false,reason:'adapter-error'})
 assert.deepEqual(await openLifeHomeEpisode({...args,read:async()=>({ok:true,verified:true,videos:[{bvid:'BV1234567890'}]}),
  begin:()=>({ok:false})}),{started:false,reason:'adapter-error',diagnosticCode:'episode-admission-failed'})
 assert.match(planner,/safe\.has\(launched\?\.diagnosticCode\)\?launched\.diagnosticCode/)
 assert.match(ui,/episode-admission-failed/)
})

test('local homepage round limit is not adapter backoff; real adapter faults still cool down',async()=>{
 const {openLifeHomeEpisode}=await import('../lib/life-home-feed-evidence.mjs')
 const {createLifeCapabilities}=await import('../lib/life-capabilities.mjs')
 let reads=0,diagnosticCode='home-round-limit'
 const id='bilibili.home',registry=createLifeCapabilities([{id,risk:'read',available:()=>({ok:true}),execute:()=>openLifeHomeEpisode({
  isCurrent:()=>true,readId:'a'.repeat(24),read:async()=>{reads++;return {ok:false,diagnosticCode}}})}])
 assert.equal((await registry.run(id)).reason,'home-round-limit')
 assert.equal(registry.inspect().available.length,1)
 diagnosticCode='transport-or-adapter-error'
 assert.equal((await registry.run(id)).reason,'adapter-error')
 assert.equal(registry.inspect().blocked[0].reason,'video-technical-backoff')
 assert.equal((await registry.run(id)).reason,'video-technical-backoff')
 assert.equal(reads,2)
})
