import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {plannerActionMenu} from '../lib/autonomous-planner.mjs'

const root=new URL('../',import.meta.url)
const index=readFileSync(new URL('index.js',root),'utf8')
const client=readFileSync(new URL('client.js',root),'utf8')
const html=readFileSync(new URL('lib/management-console.html',root),'utf8')
const lifeModelUsage=readFileSync(new URL('lib/model-task-usage.mjs',root),'utf8')

test('首页漫游有独立入口，且只有主页视频选片能力就绪时才提供',()=>{
  const skills=[{id:'bilibili.video-explore'}]
  const opts={videoEligible:true,homeEnabled:true,lifeSkills:skills}
  assert.ok(plannerActionMenu(opts).some(x=>x.action==='browse_home'))
  assert.ok(!plannerActionMenu({...opts,homeEnabled:false}).some(x=>x.action==='browse_home'))
  assert.ok(!plannerActionMenu({...opts,videoEligible:false}).some(x=>x.action==='browse_home'))
})

test('native homepage never falls back to keyword search when candidates are empty or unavailable',async()=>{
 const {openLifeHomeEpisode}=await import('../lib/life-home-feed-evidence.mjs')
 let calls=0,begins=0;const opts={isCurrent:()=>true,readId:'a'.repeat(24),begin:()=>{begins++;return {ok:true,id:'fixture'}}}
 assert.deepEqual(await openLifeHomeEpisode({...opts,read:async()=>{calls++;return {ok:true,verified:true,videos:[]}}}),{started:true,homeStatus:'empty'})
 assert.deepEqual(await openLifeHomeEpisode({...opts,read:async()=>{calls++;return {ok:false}}}),{started:false,reason:'adapter-error'})
 assert.equal(calls,2);assert.equal(begins,0)
 assert.match(index,/openLifeHomeEpisode\(\{isCurrent:current,read:\(\)=>readLifeHome\(scopeBefore,current\)/)
 assert.match(index,/begin:\(id,proof\)=>lifeOpportunities.beginHomeDiscovery\(id,proof,scopeBefore,\{actionRef\}\)/)
})

test('会话页不注册大肥鱼足迹；主 Session 已接入的多气泡能力在管理中心明确说明',()=>{
  assert.doesNotMatch(client,/slots\.inject\('conversation\.view'/)
  assert.doesNotMatch(client,/id: 'bili-watched'/)
  assert.match(html,/鱼鱼可自主选择分几条消息聊天，设置与「私信互动」共用，不会额外开启私信权限/)
  assert.doesNotMatch(html,/自然聊天已与主人私信共用多气泡协议/)
  assert.match(lifeModelUsage,/'behaviorDecision'/)
})
