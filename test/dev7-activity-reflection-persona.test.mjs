import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {createActivityFeed} from '../lib/activity-feed.mjs'
import {favoriteStyleFromPersona,publicFavoriteTopics} from '../lib/favorite-style.mjs'
import {createLifeMemoryGateway} from '../lib/life-memory-gateway.mjs'
import {createLifeReflection} from '../lib/life-reflection.mjs'

const ROOT=resolve(fileURLToPath(import.meta.url),'../..')
const read=path=>readFileSync(join(ROOT,path),'utf8')
const date=Date.parse('2026-10-21T12:00:00Z')
const temp=async fn=>{const dir=mkdtempSync(join(tmpdir(),'dsh-dev7-'));try{return await fn(dir)}finally{rmSync(dir,{recursive:true,force:true})}}

test('活动 API 固定类型与文案，绝不保存私信、评论或令牌内容',()=>temp(dir=>{
  const feed=createActivityFeed({dataDir:dir,now:()=>date})
  assert.equal(feed.publish('unknown',{text:'私信秘密'}),null)
  assert.equal(feed.publish('reflection',{count:3,token:'SECRET',text:'私信秘密'}).count,3)
  const result=feed.list({since:0,limit:1000})
  assert.equal(result.transport,'poll')
  assert.equal(result.items.length,1)
  assert.match(result.items[0].text,/人生反思/)
  assert.doesNotMatch(JSON.stringify(result),/SECRET|私信秘密|token/)
  assert.equal(feed.list({since:1}).items.length,0)
}))

test('活动 API 48 小时失效，且每次读取上限安全',()=>temp(dir=>{
  let time=date;const feed=createActivityFeed({dataDir:dir,now:()=>time})
  feed.publish('video',{count:4})
  time+=49*3600*1000
  assert.equal(feed.list().items.length,0)
  feed.publish('system')
  assert.deepEqual(feed.list().items.map(x=>x.kind),['system'])
}))

test('自建收藏夹仅依据当前人设风格与公开兴趣，不使用隐私材料',()=>{
  assert.equal(favoriteStyleFromPersona('嘴硬傲娇'), 'tsundere')
  assert.equal(favoriteStyleFromPersona('温柔体贴'), 'gentle')
  assert.equal(favoriteStyleFromPersona('元气可爱'), 'playful')
  assert.equal(favoriteStyleFromPersona('冷静理性'), 'calm')
  assert.equal(favoriteStyleFromPersona('没有关键词'), '')
  assert.equal(publicFavoriteTopics('["游戏","AI" ]',[{topic:'美食',secret:'秘密'}]),'游戏、AI、美食')
  assert.doesNotMatch(publicFavoriteTopics('["游戏"]',[{topic:'美食',actorUid:'1234',text:'private'}]),/private|1234/)
})

test('反思无产出可诊断，不虚构长期认识、不会强制生成人格证据',()=>temp(async dir=>{
  const ACCOUNT_TAG='a'.repeat(16)
const cfg=()=>({mainSessionMemoryEnabled:true,mainSessionMemoryAutoBili:true,mainSessionReflectionAuto:true,mainSessionMemoryHalfLifeDays:30})
  const gate=createLifeMemoryGateway({dataDir:dir,getConfig:cfg,now:()=>date,getAccountTag:()=>ACCOUNT_TAG})
  const events=[{kind:'watch',accountTag:ACCOUNT_TAG,key:'watch:dev7:one',bvid:'BV1111111111',day:'2026-10-21',title:'普通公开视频',tier:'可以看'}]
  gate.recordEvents(events)
  let called=0;const seen=[]
  const life=createLifeReflection({dataDir:dir,getConfig:cfg,memoryGateway:gate,now:()=>date,getAccountTag:()=>ACCOUNT_TAG,
    getPersonalityEnabled:()=>true,onResult:x=>seen.push(x),
    invokeModel:async()=>JSON.stringify({memories:[],note:'证据不足',trait_proposals:[]}),
    commitMemories:()=>{called++;return {added:0,rows:[]}}})
  life.addEvents(events)
  const r=await life.reflect({force:true})
  assert.equal(r.ok,true)
  assert.equal(r.processed,1)
  assert.equal(r.diagnosis,'model-no-insight')
  assert.equal(r.created,0)
  assert.equal(r.personalityAccepted,0)
  assert.equal(called,1)
  assert.equal(life.status().recentPublicRun.diagnosis,'model-no-insight')
  assert.equal((await life.reflect({force:true})).processed,0)
  assert.equal(seen.length,1)
  gate.close()
}))

test('dev.7 管理页面与工具入口保留沙盒隔离、安全权限和第三方卡片仅引用',()=>{
  const html=read('lib/management-console.html'),ui=read('lib/management-console.js'),server=read('index.js'),py=read('vendor/bilibili-mcp/mcp_server.py')
  assert.match(html,/人格成长|人格发展/)
  assert.match(ui,/尚无真实人格变化/)
  assert.match(ui,/模拟尚无变化/)
  assert.doesNotMatch(html,/aigengtu\.com\/persona/)
  assert.match(ui,/外部平台\/工具指令/)
  assert.doesNotMatch(html,/activity-ticker-text/)
  assert.match(server,/activity-feed/)
  assert.match(server,/BILI_FISH_FAVORITE_STYLE/)
  assert.match(py,/automatic=True/)
  assert.match(py,/if automatic:/)
  assert.match(server,/socialPolicyGate/)
})

for(const mode of ['clear','changed','withdrawn','fuzzy'])test('reflection source comparison '+mode,()=>temp(async dir=>{
  const account='a'.repeat(16),getConfig=()=>({mainSessionMemoryEnabled:true,mainSessionMemoryAutoBili:true,mainSessionReflectionAuto:true})
  const events=[1,2,3,4].map(n=>({kind:'watch',accountTag:account,key:'watch:comparison:'+n,bvid:'BV111111111'+(n===4?'2':'1'),day:'2026-10-21',title:'原始标题不交付',tier:'可以看'}))
  let changed=false,writes=0,prompt=''
  const memoryGateway={
    reflectionEvidence:keys=>events.filter((e,i)=>keys.includes(e.key)&&!(changed&&mode==='withdrawn'&&i===0)).map((e,i)=>({
      id:'source-'+e.key,key:e.key,at:date,kind:'watch',visibility:'public-event',
      bvid:changed&&i===0&&mode==='changed'?'BV2222222222':e.bvid,
      text:'我观察过这段画面的一处细节'+i,stage:mode==='fuzzy'?'fuzzy':'clear'})),
    recordAssociations:()=>assert.fail(),memoryDetailInfo:()=>({available:true})}
  const engine=createLifeReflection({dataDir:dir,getConfig,memoryGateway,now:()=>date,getAccountTag:()=>account,
    readPublicDetail:()=>assert.fail(),invokeModel:async p=>{
      prompt=p;changed=true
      const ids=JSON.parse(p.split('<candidate_data>').at(-1).split('</candidate_data>')[0]).map(r=>r.id)
      return JSON.stringify({memories:mode==='fuzzy'?[]:[{kind:'experience',candidate_ids:ids.slice(0,2),
        insight:'我发现比较两次观察时关注点会发生变化',behavior:'下次我会先核对原有的观察',importance:0.6,tags:[]}]})
    },commitMemories:rows=>{writes+=rows.length;return {ok:true,added:rows.length,rows:rows.map((r,i)=>({...r,id:'m'+i}))}}})
  engine.addEvents(events)
  const result=await engine.reflect({force:true})
  assert.equal(prompt.includes('本批可对照的同一公开视频经历'),mode!=='fuzzy')
  assert.doesNotMatch(prompt,/BV111111111|原始标题不交付/)
  assert.equal(writes,mode==='clear'?1:0)
  if(mode==='clear'){assert.equal(result.comparisonGroups,1);assert.equal(result.detailRecallOffered,3);assert.equal(result.created,1)}
  if(['withdrawn','changed'].includes(mode))assert.equal(result.ok,false)
}))
