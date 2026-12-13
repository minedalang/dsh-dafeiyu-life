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
test('Python server limits recommendation list to one round call; nothing is published',()=>{
 const server=src('vendor/bilibili-mcp/mcp_server.py')
 const helper=src('vendor/bilibili-mcp/home_recommendations.py')
 assert.match(server,/_HOME_RECOMMEND_REQUESTED = True/)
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
