import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createEmotionalState} from '../lib/emotional-state.mjs'
import {usableSubtitle,visionDecision} from '../lib/video-vision-policy.mjs'

const dir=()=>mkdtempSync(join(tmpdir(),'dafeiyu-vision-emotion-'))
test('看不看、看多深由鱼鱼自己选择；无字幕不再强制视觉；开关和单轮保护仍有效，旧每日额度参数不再阻断',()=>{
 assert.equal(usableSubtitle({message:'该视频没有字幕'}),false)
 assert.equal(usableSubtitle({text:'字幕by 张三'}),false)
 assert.equal(usableSubtitle('{"error":"subtitle failed"}'),false)
 assert.equal(usableSubtitle({text:'这里是一段真实完整的字幕内容，希望你能理解。'}),true)
 assert.equal(visionDecision({subtitle:{message:'该视频没有字幕'},enabled:true}).kind,'skipped')
 assert.equal(visionDecision({subtitle:{message:'该视频没有字幕'},enabled:true,depth:'standard'}).attempt,true)
 assert.equal(visionDecision({subtitle:{message:'该视频没有字幕'},enabled:true,depth:'deep'}).attempt,true)
 assert.equal(visionDecision({subtitle:null,enabled:true,depth:'skim',visualQuestion:true}).attempt,false)
 assert.equal(visionDecision({subtitle:{text:'完整且可用的字幕线索已经拿到了'},enabled:true}).attempt,false)
 assert.equal(visionDecision({subtitle:{text:'完整且可用的字幕线索已经拿到了'},enabled:true,visualQuestion:true}).attempt,true)
 assert.equal(visionDecision({subtitle:null,enabled:false}).attempt,false)
 assert.equal(visionDecision({subtitle:null,enabled:true,quotaRemaining:0,depth:'deep'}).kind,'chosen')
 assert.equal(visionDecision({subtitle:null,enabled:true,roundRemaining:0,depth:'standard'}).attempt,false)
})
test('持续开心与温暖不再把活力/社交意愿/好奇心/正向度刷成100',()=>{
 const home=dir();let now=1793700000000
 try{
  const x=createEmotionalState({dataDir:home,now:()=>now})
  for(let i=0;i<30;i++){x.update({mood:i%3?'joyful':'warm',intensity:3,source:'comment'});now+=2*60*1000}
  const s=x.snapshot()
  assert.ok(s.sociality>60&&s.sociality<90,`sociality=${s.sociality}`)
  assert.ok(s.energy>60&&s.energy<90,`energy=${s.energy}`)
  assert.ok(s.curiosity>40&&s.curiosity<80,`curiosity=${s.curiosity}`)
  assert.ok(s.valence>30&&s.valence<90,`valence=${s.valence}`)
  x.update({mood:'tired',intensity:3,source:'life-reflection'})
  assert.ok(x.snapshot().energy<s.energy)
 }finally{rmSync(home,{recursive:true,force:true})}
})
test('历史已贴顶状态在新事件后自然回落，旧快照不重写或伪造',()=>{
 const home=dir();let now=1793700000000
 try{
  const x=createEmotionalState({dataDir:home,now:()=>now})
  x.update({mood:'joyful',intensity:2,source:'dm'})
  const file=join(home,'life-memory','emotional-state.json')
  const stored=JSON.parse(readFileSync(file,'utf8'))
  for(const key of ['energy','curiosity','sociality','valence'])stored.current[key]=100
  writeFileSync(file,JSON.stringify(stored))
  now+=1000
  x.update({mood:'curious',intensity:2,source:'comment'})
  const snap=x.snapshot()
  assert.ok(snap.energy<100&&snap.sociality<100&&snap.valence<100)
  assert.equal(snap.history.length,2)
  assert.equal(snap.history[0].state.energy<100,true)
 }finally{rmSync(home,{recursive:true,force:true})}
})
test('视频 Agent 单次选片、入选后自主观看；其他 Life 入口仍按显式视觉深度选择',()=>{
 const idx=readFileSync(new URL('../index.js',import.meta.url),'utf8')
 const charter=readFileSync(new URL('../prompts/duty.md',import.meta.url),'utf8')
 assert.match(idx,/begin:\(id,proof\)=>lifeOpportunities.beginHomeDiscovery\(id,proof,scopeBefore\)/)
 const episode=readFileSync(new URL('../lib/autonomous-planner.mjs',import.meta.url),'utf8')
 assert.match(episode,/recordLifeVideoSelection/);assert.match(episode,/executeLifeVideoObservation/)
 assert.doesNotMatch(idx,/没有可用字幕\/转写文本.*必须优先调用一次 bili_preview_vision/)
 assert.match(idx,/visionDecision\(\{subtitle,enabled:/)
 assert.match(charter,/入选后自由行动[\s\S]*bili_watch_video/)
 assert.match(idx,/view_depth:\{type:'string'/)
 const mcp=readFileSync(new URL('../vendor/bilibili-mcp/mcp_server.py',import.meta.url),'utf8')
 assert.match(mcp,/async def bili_subtitle\(bvid: str, auto_vision_on_missing: bool = False\)/)
 assert.match(mcp,/auto_vision_on_missing and os\.environ\.get\('BILI_VISION_ENABLED'\)/)
 assert.match(mcp,/await bili_preview_vision\(bvid\)/)
 assert.match(idx,/getSubtitle:\(bvid\)=>call\('bili_subtitle',\{bvid,auto_vision_on_missing:false\}\)/)
})

test('近期开心与累积负向状态共存，统一表达保留两种线索且不泄露历史',()=>{
 const home=dir();let now=1793700000000
 try{
  const x=createEmotionalState({dataDir:home,now:()=>now})
  for(let i=0;i<8;i++){x.update({mood:'sad',intensity:3,source:'dm'});now+=3600000}
  x.update({mood:'joyful',intensity:1,source:'comment'});
  x.attachContext({at:now,source:'comment',incoming:'PRIVATE-MARKER',generated:'PRIVATE-REPLY'})
  const before=x.snapshot();assert.equal(before.mood,'joyful');assert.ok(before.valence<0)
  const file=join(home,'life-memory','emotional-state.json'),bytes=readFileSync(file)
  for(const text of [x.ownerContext(),x.agentContext()]){
   assert.match(text,/开心/);assert.ok(text.includes(String(before.valence)));assert.doesNotMatch(text,/PRIVATE-MARKER|PRIVATE-REPLY/)
  }
  assert.match(x.styleHint(),/不必迎合单一标签/)
  assert.deepEqual(readFileSync(file),bytes,'read-only projection must not rewrite state or history')
  assert.deepEqual(x.snapshot(),before)
  const restarted=createEmotionalState({dataDir:home,now:()=>now});assert.equal(restarted.snapshot().valence,before.valence)
  const disabled=createEmotionalState({dataDir:home,now:()=>now,isEnabled:()=>false});assert.equal(disabled.agentContext(),'');assert.equal(disabled.styleHint(),'');assert.doesNotMatch(disabled.ownerContext(),/开心/)
 }finally{rmSync(home,{recursive:true,force:true})}
})
