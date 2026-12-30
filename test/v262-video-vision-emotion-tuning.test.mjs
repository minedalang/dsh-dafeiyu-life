import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createBackup,restoreBackupFiles,validateBackup} from '../lib/data-backup.mjs'
import {projectLifeDecisionState} from '../lib/life-system-integration.mjs'
import {createHash} from 'node:crypto'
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
 assert.match(idx,/begin:\(id,proof\)=>lifeOpportunities.beginHomeDiscovery\(id,proof,scopeBefore,\{actionRef\}\)/)
 const episode=readFileSync(new URL('../lib/autonomous-planner.mjs',import.meta.url),'utf8')
 assert.match(episode,/recordLifeVideoSelection/);assert.match(episode,/executeLifeVideoObservation/)
 assert.doesNotMatch(idx,/没有可用字幕\/转写文本.*必须优先调用一次 bili_preview_vision/)
 assert.match(idx,/visionDecision\(\{subtitle,enabled:/)
 assert.match(charter,/入选后自由行动[\s\S]*bili_watch_video/)
 assert.match(idx,/view_depth:\{type:'string'/)
 const mcp=readFileSync(new URL('../vendor/bilibili-mcp/mcp_server.py',import.meta.url),'utf8')
 assert.match(mcp,/async def bili_subtitle\(bvid: str, auto_vision_on_missing: bool = False, part: int \| None = None\)/)
 assert.match(mcp,/if part is not None:\s+if type\(part\) is not int or not 1 <= part <= 10000 or auto_vision_on_missing:/)
 assert.match(mcp,/auto_vision_on_missing and os\.environ\.get\('BILI_VISION_ENABLED'\)/)
 assert.match(mcp,/await bili_preview_vision\(bvid\)/)
 assert.match(idx,/getSubtitle:\(bvid\)=>call\('bili_subtitle',\{bvid,auto_vision_on_missing:false\}\)/)
})

test('当前统一表达只采用独立新层且不泄露历史',()=>{
 const home=dir();let now=1793700000000
 try{
  const x=createEmotionalState({dataDir:home,now:()=>now})
  for(let i=0;i<8;i++){x.update({mood:'sad',intensity:3,source:'dm'});now+=3600000}
  x.update({mood:'joyful',intensity:1,source:'comment'});
  x.attachContext({at:now,source:'comment',incoming:'PRIVATE-MARKER',generated:'PRIVATE-REPLY'})
  const before=x.snapshot();assert.equal(before.mood,'joyful');assert.ok(before.valence<0)
  const file=join(home,'life-memory','emotional-state.json'),bytes=readFileSync(file)
  for(const text of [x.ownerContext(),x.agentContext()]){
   assert.match(text,/开心/);assert.match(text,/低落/);assert.ok(text.includes('独立长期心境正负度='+before.layers.longTermMood));assert.doesNotMatch(text,/PRIVATE-MARKER|PRIVATE-REPLY|兼容|累积正负度|最近仍有效的情绪标签/)
  }
  assert.match(x.styleHint(),/不必迎合单一标签/)
  assert.deepEqual(readFileSync(file),bytes,'read-only projection must not rewrite state or history')
  assert.deepEqual(x.snapshot(),before)
  const restarted=createEmotionalState({dataDir:home,now:()=>now});assert.equal(restarted.snapshot().valence,before.valence)
  const disabled=createEmotionalState({dataDir:home,now:()=>now,isEnabled:()=>false});assert.equal(disabled.agentContext(),'');assert.equal(disabled.styleHint(),'');assert.doesNotMatch(disabled.ownerContext(),/开心/)
 }finally{rmSync(home,{recursive:true,force:true})}
})

const H=3600000,T=1793700000000,key='d'.repeat(32)
const stored=home=>JSON.parse(readFileSync(join(home,'life-memory','emotional-state.json'),'utf8'))
const emotionalFile=home=>join(home,'life-memory','emotional-state.json')
test('多时间尺度：持续低落、短暂开心、同时存在、长时自然恢复；解析值与真实持久状态一致',()=>{
 const home=dir();let now=T
 try{
  const e=createEmotionalState({dataDir:home,now:()=>now})
  for(let i=0;i<72;i++){e.update({mood:'sad',intensity:3,source:'comment'});now+=H}
  const before=e.snapshot().layers;assert.ok(before.longTermMood< -15)
  e.update({mood:'joyful',intensity:3,source:'comment'})
  const after=e.snapshot().layers;assert.equal(after.longTermMood,before.longTermMood);assert.ok(after.shortTermValence>0)
  assert.deepEqual(after.feelings.map(x=>x.mood),['joyful','sad']);assert.equal(after.feelings[0].intensity,81)
  const bytes=readFileSync(emotionalFile(home)),l=stored(home).layers
  now+=3*H
  const a=Math.LN2/3,b=Math.LN2/72,f=Math.exp(-3*a),m=Math.exp(-3*b)
  const expected=l.mood*m+b*l.fast*(f-m)/(b-a),later=e.snapshot().layers
  assert.equal(later.longTermMood,Math.round(expected));assert.equal(later.shortTermValence,Math.round(l.fast*f));assert.equal(later.feelings[0].intensity,41)
  assert.deepEqual(createEmotionalState({dataDir:home,now:()=>now}).snapshot().layers,later)
  assert.deepEqual(readFileSync(emotionalFile(home)),bytes)
  now+=30*24*H;assert.equal(e.snapshot().layers.longTermMood,0);assert.deepEqual(e.snapshot().layers.feelings,[])
 }finally{rmSync(home,{recursive:true,force:true})}
})
test('同一真实事件多感受原子提交：顺序无关、一次加权、单条历史、重复与重置保持幂等',()=>{
 const homes=[dir(),dir()];let now=T
 try{
  const states=homes.map(dataDir=>createEmotionalState({dataDir,now:()=>now}));const extra=[{mood:'sad',intensity:2},{mood:'curious',intensity:1}]
  for(const [i,e] of states.entries()){
   assert.equal(e.update({mood:'joyful',intensity:2,source:'main-session',eventKey:key,additionalFeelings:i?[...extra].reverse():extra}).ok,true)
   const l=e.snapshot().layers;assert.equal(l.longTermMood,0);assert.equal(l.shortTermValence,Math.round((72*2-62*2+30)/5*.41));assert.equal(l.feelings.length,3);assert.equal(e.snapshot().history.length,1)
   assert.deepEqual(e.snapshot().history[0].additionalFeelings,[extra[1],extra[0]])
  }
  assert.deepEqual(stored(homes[0]).layers,stored(homes[1]).layers)
  const e=states[0],bytes=readFileSync(emotionalFile(homes[0]));now+=H
  assert.equal(e.update({mood:'sad',source:'main-session',eventKey:key}).duplicate,true);assert.deepEqual(readFileSync(emotionalFile(homes[0])),bytes)
  for(const bad of [[{mood:'joyful',intensity:1}],[{mood:'sad',intensity:4}],[{mood:'sad',intensity:2,text:'private'}],null]){
   assert.equal(e.update({mood:'joyful',additionalFeelings:bad}).ok,false);assert.deepEqual(readFileSync(emotionalFile(homes[0])),bytes)
  }
  assert.equal(e.reset().layers.status,'uninitialized');assert.equal(e.update({mood:'sad',eventKey:key}).duplicate,true);assert.equal(e.snapshot().layers.status,'uninitialized')
 }finally{for(const home of homes)rmSync(home,{recursive:true,force:true})}
})
test('旧 v1 只读兼容、不推造情绪层；首次新事件迁移，旧备份仍可恢复',()=>{
 const home=dir(),target=dir();let now=T
 try{
  mkdirSync(join(home,'life-memory'));const legacy={version:1,current:{mood:'sad',intensity:81,valence:-60,energy:30,curiosity:31,sociality:28,updatedAt:T},history:[{at:T,mood:'sad',intensity:3,source:'comment',eventKey:key}],appliedEventKeys:[key]}
  writeFileSync(emotionalFile(home),JSON.stringify(legacy));const bytes=readFileSync(emotionalFile(home)),e=createEmotionalState({dataDir:home,now:()=>now})
  assert.equal(e.snapshot().layers.status,'uninitialized');assert.equal(e.snapshot().valence,-60);assert.deepEqual(readFileSync(emotionalFile(home)),bytes)
  assert.equal(e.update({mood:'warm',eventKey:key}).duplicate,true);assert.deepEqual(readFileSync(emotionalFile(home)),bytes)
  const backup=createBackup({root:home,config:{},sqlite:{}});restoreBackupFiles(target,backup);assert.deepEqual(stored(target),legacy)
  now+=H;e.update({mood:'joyful',intensity:2});assert.equal(stored(home).version,2);assert.deepEqual(e.snapshot().layers.feelings,[{mood:'joyful',intensity:54}]);assert.equal(e.snapshot().layers.longTermMood,0)
  assert.deepEqual(stored(home).history[0],legacy.history[0]);assert.ok(stored(home).appliedEventKeys.includes(key))
 }finally{for(const d of [home,target])rmSync(d,{recursive:true,force:true})}
})
test('v2 完整备份往返及损坏结构拒绝，原凭据继续有效',()=>{
 const home=dir(),target=dir();let now=T
 try{
  const e=createEmotionalState({dataDir:home,now:()=>now});e.update({mood:'warm',intensity:3,eventKey:key,additionalFeelings:[{mood:'sad',intensity:1}]})
  now+=2*H;const backup=createBackup({root:home,config:{},sqlite:{}});restoreBackupFiles(target,backup)
  const restored=createEmotionalState({dataDir:target,now:()=>now});assert.deepEqual(restored.snapshot(),e.snapshot());assert.equal(restored.update({mood:'sad',eventKey:key}).duplicate,true)
  for(const mutate of [x=>{x.layers.mood=101},x=>{x.layers.feelings.uid=123},x=>{x.layers.at=-1},x=>{x.history[0].additionalFeelings=[{mood:'warm',intensity:1}]},x=>{delete x.layers}]){
   const bad=structuredClone(backup),name='life-memory/emotional-state.json',x=JSON.parse(bad.files[name]);mutate(x);bad.files[name]=JSON.stringify(x);bad.manifest.files[name]=createHash('sha256').update(JSON.stringify(bad.files[name])).digest('hex')
   assert.throws(()=>validateBackup(bad),/情绪状态备份无效/)
  }
 }finally{for(const d of [home,target])rmSync(d,{recursive:true,force:true})}
})
test('时钟回拨不反向积分、不回移层时间锚；禁用不写且不投影历史或来源',()=>{
 const home=dir();let now=T,enabled=true
 try{
  const e=createEmotionalState({dataDir:home,now:()=>now,isEnabled:()=>enabled});e.update({mood:'sad',intensity:3,source:'dm'});now+=H;e.update({mood:'warm',intensity:2});const before=e.snapshot().layers,anchor=stored(home).layers.at
  now-=2*H;assert.deepEqual(e.snapshot().layers,before);e.update({mood:'curious',intensity:1});assert.equal(stored(home).layers.at,anchor);assert.equal(e.snapshot().layers.longTermMood,before.longTermMood)
  const snapshot=e.snapshot();snapshot.layers.source='PRIVATE-MARKER';snapshot.layers.feelings[0].cause='PRIVATE-MARKER';assert.doesNotMatch(JSON.stringify(projectLifeDecisionState(snapshot)),/PRIVATE-MARKER|history|source/)
  enabled=false;const bytes=readFileSync(emotionalFile(home));assert.equal(e.update({mood:'joyful'}).skipped,'disabled');assert.deepEqual(projectLifeDecisionState(e.snapshot()),{status:'disabled'});assert.equal(e.agentContext(),'');assert.deepEqual(readFileSync(emotionalFile(home)),bytes)
 }finally{rmSync(home,{recursive:true,force:true})}
})


test('持续积极感受逐渐改变长期心境；只读频率不影响演进和持久文件',()=>{
 const homes=[dir(),dir()];let now=T
 try{
  const states=homes.map(dataDir=>createEmotionalState({dataDir,now:()=>now}));
  for(let i=0;i<72;i++){for(const e of states)e.update({mood:'warm',intensity:3});for(let j=0;j<4;j++){now+=H/4;states[0].snapshot()}}
  const a=states[0].snapshot().layers,b=states[1].snapshot().layers;assert.deepEqual(a,b);assert.ok(a.longTermMood>15);assert.deepEqual(stored(homes[0]),stored(homes[1]));
 }finally{for(const d of homes)rmSync(d,{recursive:true,force:true})}
})

test('管理页真实渲染函数区分长期心境、短时综合值和并存感受，并按新层变化刷新',()=>{
 const src=readFileSync(new URL('../lib/management-console.js',import.meta.url),'utf8'),start=src.indexOf('  const renderMoodCurrent=s=>'),end=src.indexOf('  const renderEmotion=',start)
 assert.ok(start>=0&&end>start)
 const node=(tag,text='',className='')=>({tag,text,className,children:[],style:{},dataset:{},classList:{add(){}},appendChild(x){this.children.push(x)},replaceChildren(){this.children=[]},setAttribute(){}})
 const elements={'emotion-status':node('span'),'emotion-current':node('div')},add=(n,...xs)=>xs.forEach(x=>n.appendChild(x)),info=x=>node('p',x),names={joyful:'开心',sad:'低落',neutral:'平稳'}
 const render=new Function('$','node','add','info','moodNames','applyMoodTheme',`let moodCurrentFingerprint='';${src.slice(start,end)}return renderMoodCurrent`)(k=>elements[k],node,add,info,names,()=>{})
 const s={enabled:true,mood:'joyful',label:'开心',intensity:81,valence:-19,energy:56,curiosity:45,sociality:45,layers:{status:'current',longTermMood:-23,shortTermValence:17,feelings:[{mood:'joyful',intensity:81},{mood:'sad',intensity:64}]}}
 const text=()=>JSON.stringify(elements['emotion-current']);render(s);assert.match(text(),/长期心境/);assert.match(text(),/即时综合正负度/);assert.match(text(),/开心 · 81\/100/);assert.match(text(),/低落 · 64\/100/);assert.doesNotMatch(text(),/兼容|最近情绪标签/);assert.match(text(),/心境偏低落/);assert.match(text(),/"valence":"negative"/);assert.match(text(),/"valence":"positive"/)
 s.layers.longTermMood=-22;render(s);assert.match(text(),/"text":"-22"/);s.layers={status:'uninitialized'};render(s);assert.match(text(),/等待新的生活感受/);assert.doesNotMatch(text(),/低落 · 64/)
})


test('新事件分层历史为原子真实采样，旧 v2 无采样不补造，主 Session 备份可往返',()=>{
 const home=dir(),target=dir();let now=T
 try{
  const e=createEmotionalState({dataDir:home,now:()=>now});e.update({mood:'sad',source:'main-session',eventKey:key});const legacy=stored(home);delete legacy.history[0].layerState;writeFileSync(emotionalFile(home),JSON.stringify(legacy));const bytes=readFileSync(emotionalFile(home));
  assert.equal(e.snapshot().history[0].layerState,undefined);assert.deepEqual(readFileSync(emotionalFile(home)),bytes)
  now+=H;e.update({mood:'joyful',source:'main-session',additionalFeelings:[{mood:'sad',intensity:2}]});const captured=e.snapshot();assert.deepEqual(captured.history[0].layerState,captured.layers);assert.deepEqual(stored(home).history[0],legacy.history[0]);
  now+=2*H;assert.deepEqual(e.snapshot().history[0].layerState,captured.layers);assert.notDeepEqual(e.snapshot().layers,captured.layers)
  const backup=createBackup({root:home,config:{},sqlite:{}});restoreBackupFiles(target,backup);assert.deepEqual(createEmotionalState({dataDir:target,now:()=>now}).snapshot(),e.snapshot());
  for(const mutate of [x=>x.history[1].layerState.longTermMood=101,x=>x.history[1].layerState.feelings.push({mood:'joyful',intensity:1}),x=>x.history[1].layerState.feelings[0].cause='private',x=>x.history[1].layerState=null]){
   const bad=structuredClone(backup),name='life-memory/emotional-state.json',x=JSON.parse(bad.files[name]);mutate(x);bad.files[name]=JSON.stringify(x);bad.manifest.files[name]=createHash('sha256').update(JSON.stringify(bad.files[name])).digest('hex');assert.throws(()=>validateBackup(bad),/情绪状态备份无效/);writeFileSync(emotionalFile(target),bad.files[name]);assert.throws(()=>createEmotionalState({dataDir:target,now:()=>now}).snapshot(),/情绪历史分层快照不合法/)
  }
  e.reset();assert.equal(e.snapshot().history[0].layerState,undefined);assert.deepEqual(e.snapshot().history[1].layerState,captured.layers)
 }finally{for(const d of [home,target])rmSync(d,{recursive:true,force:true})}
})

test('真实趋势渲染使用有证据的新层，旧记录和重置之间断线，独立生活状态保留',()=>{
 const src=readFileSync(new URL('../lib/management-console.js',import.meta.url),'utf8'),start=src.indexOf('  const renderEmotionTrends=s=>'),end=src.indexOf('  const renderEmotion=',start);
 const node=(tag,text='',className='')=>({tag,text,className,children:[],attrs:{},dataset:{},style:{setProperty(){}},appendChild(x){this.children.push(x)},replaceChildren(){this.children=[]},setAttribute(k,v){this.attrs[k]=v}})
 const target=node('div'),add=(n,...xs)=>xs.forEach(x=>n.appendChild(x)),info=x=>node('p',x),doc={createElementNS:(ns,tag)=>node(tag)};
 const render=new Function('$','node','add','info','document',src.slice(start,end)+'return renderEmotionTrends')(()=>target,node,add,info,doc);
 const at=n=>new Date(T+n*H).toISOString(),state={energy:40,curiosity:52,sociality:45,intensity:90,valence:-88},layerState={status:'current',longTermMood:-10,shortTermValence:20,feelings:[]};
 const s={enabled:false,...state,history:[{at:at(4),state,layerState:{...layerState,longTermMood:-8}},{at:at(3),source:'owner-reset',state},{at:at(2),state,layerState},{at:at(1),state,layerState},{at:at(0),state}]};
 const all=(n)=>[n,...n.children.flatMap(all)];render(s);const paths=all(target).filter(n=>n.tag==='path'),metrics=paths.map(n=>n.dataset.metric);assert.deepEqual(metrics,['longTermMood','shortTermValence','energy','curiosity','sociality']);const d=paths[0].attrs.d;assert.equal((d.match(/M/g)||[]).length,2);assert.equal((d.match(/L/g)||[]).length,1);assert.equal(all(target.children[0]).filter(n=>n.tag==='circle').length,6);
 assert.doesNotMatch(JSON.stringify(target),/兼容|情绪强度|累积正负度/);render({...s,history:[{at:at(0),state}]});assert.match(JSON.stringify(target.children[0]),/暂无真实状态采样/);assert.equal(all(target.children[0]).filter(n=>n.tag==='path').length,0)
})

const moodStyleDouble=()=>{
 const values=new Map();
 return {values,getPropertyValue:key=>values.get(key)||'',setProperty:(key,value)=>values.set(key,value),removeProperty:key=>values.delete(key)}
}
test('页面主题只取新层实际即时感受，未初始化不再取旧标签，暂停清除主题',()=>{
 const src=readFileSync(new URL('../lib/management-console.js',import.meta.url),'utf8'),start=src.indexOf('  const createMoodThemePalette='),end=src.indexOf('  const refreshMoodTheme=',start),doc={documentElement:{dataset:{},style:moodStyleDouble()}};
 const render=new Function('document','moodNames','platformUIReady','onboarding',src.slice(start,end)+'return applyMoodTheme')(doc,{sad:'低落',joyful:'开心',neutral:'平稳'},()=>true,{capabilities:{active:{persona:true}}});
 render({enabled:true,mood:'sad',layers:{status:'uninitialized'}});assert.equal(doc.documentElement.dataset.fishMood,'neutral');render({enabled:true,mood:'sad',layers:{status:'current',feelings:[{mood:'sad',intensity:10},{mood:'joyful',intensity:81}]}});assert.equal(doc.documentElement.dataset.fishMood,'joyful');render({enabled:false});assert.equal(doc.documentElement.dataset.fishMood,undefined)
})

test('旧情绪文件仍可读取但不再驱动当前角色提示，缺少新层不伪造感受',()=>{
 const home=dir();let now=T
 try{
  mkdirSync(join(home,'life-memory'));writeFileSync(emotionalFile(home),JSON.stringify({version:1,current:{mood:'irritated',intensity:81,valence:-60,energy:35,curiosity:42,sociality:20,updatedAt:T},history:[],appliedEventKeys:[]}));
  const e=createEmotionalState({dataDir:home,now:()=>now}),bytes=readFileSync(emotionalFile(home));
  assert.equal(e.snapshot().mood,'irritated');assert.equal(e.snapshot().valence,-60)
  for(const text of [e.ownerContext(),e.agentContext()]){assert.match(text,/尚未记录新的即时感受或长期心境/);assert.doesNotMatch(text,/烦躁|兼容|累积正负度|-60/)}
  assert.equal(e.styleHint(),'');assert.deepEqual(projectLifeDecisionState(e.snapshot()),{status:'current',energy:35,curiosity:42,sociality:20,layers:{status:'uninitialized'}})
  assert.deepEqual(readFileSync(emotionalFile(home)),bytes)
  now+=H;e.update({mood:'joyful',intensity:2});assert.match(e.ownerContext(),/开心 54\/100/);assert.doesNotMatch(e.ownerContext(),/烦躁|累积正负度/)
 }finally{rmSync(home,{recursive:true,force:true})}
})


test('management theme shows actual accent, expiry, uninitialized state and paused/unavailable distinctly',()=>{
 const src=readFileSync(new URL('../lib/management-console.js',import.meta.url),'utf8'),start=src.indexOf('  const createMoodThemePalette='),end=src.indexOf('  let moodReadEpoch=',start)
 const label={},doc={documentElement:{dataset:{},style:moodStyleDouble()},getElementById:()=>label},onboarding={capabilities:{active:{persona:true}}}
 const apply=new Function('document','moodNames','platformUIReady','onboarding',src.slice(start,end)+'return applyMoodTheme')(doc,{warm:'温暖',curious:'好奇',sad:'低落',neutral:'平稳'},()=>true,onboarding)
 apply({enabled:true,mood:'sad',layers:{status:'current',longTermMood:20,feelings:[{mood:'warm',intensity:12},{mood:'curious',intensity:25}]}})
 assert.equal(doc.documentElement.dataset.fishMood,'curious');assert.match(label.textContent,/好奇/);assert.match(label.textContent,/长期心境：偏愉快 \+20/);const base=doc.documentElement.style.getPropertyValue('--fish-ambient-day-a');const curious=doc.documentElement.style.getPropertyValue('--fish-action-filled')
 apply({enabled:true,mood:'sad',layers:{status:'current',longTermMood:20,feelings:[{mood:'warm',intensity:12}]}})
 assert.equal(doc.documentElement.dataset.fishMood,'warm');assert.match(label.textContent,/温暖/);assert.equal(doc.documentElement.style.getPropertyValue('--fish-ambient-day-a'),base);assert.notEqual(doc.documentElement.style.getPropertyValue('--fish-action-filled'),curious)
 apply({enabled:true,mood:'sad',layers:{status:'current',longTermMood:20,feelings:[]}})
 assert.equal(doc.documentElement.dataset.fishMood,'neutral');assert.match(label.textContent,/即时感受已平稳/);assert.equal(doc.documentElement.style.getPropertyValue('--fish-ambient-day-a'),base);assert.match(label.textContent,/偏愉快/)
 apply({enabled:true,mood:'sad',layers:{status:'current',longTermMood:-100,feelings:[{mood:'warm',intensity:Infinity}]}});assert.match(label.textContent,/即时感受暂不可读/);assert.match(label.textContent,/偏低落/);assert.equal(doc.documentElement.dataset.fishMood,'neutral')
 apply({enabled:true,mood:'sad',layers:{status:'current',feelings:[{mood:'curious',intensity:25}]}});assert.match(label.textContent,/长期心境暂不可读/);assert.equal(doc.documentElement.dataset.fishMood,'curious')
 apply({enabled:true,mood:'sad',layers:{status:'uninitialized'}});assert.match(label.textContent,/等待真实感受/);assert.equal(doc.documentElement.style.values.size,0)
 apply({enabled:false});assert.equal(doc.documentElement.dataset.fishMood,undefined);assert.match(label.textContent,/暂停/);assert.equal(doc.documentElement.style.values.size,0)
 apply(null);assert.match(label.textContent,/暂不可读/)
 onboarding.capabilities.active.persona=false;apply({enabled:true});assert.equal(label.hidden,true);assert.equal(doc.documentElement.dataset.fishMood,undefined)
})

test('management theme coalesces only current navigation and never applies an old cancelled or late snapshot',async()=>{
 const src=readFileSync(new URL('../lib/management-console.js',import.meta.url),'utf8'),start=src.indexOf('  const createMoodThemePalette='),end=src.indexOf('  const syncSharedLifeBanner=',start)
 const label={},doc={documentElement:{dataset:{},style:moodStyleDouble()},getElementById:()=>label},onboarding={capabilities:{active:{persona:true}}},requests=[]
 const request=(url,body,options)=>new Promise((resolve,reject)=>requests.push({url,options,resolve,reject}))
 const controls=new Function('document','moodNames','platformUIReady','onboarding','request',`let navigationScope={cancelled:false},active='persona',moodSnapshotPending=null;const lifePanorama={setMood(){}},renderMoodCurrent=s=>applyMoodTheme(s);${src.slice(start,end)}return {refreshMoodTheme,nav(tab){navigationScope.cancelled=true;navigationScope={cancelled:false,check(){if(this.cancelled)throw Error('cancelled')}};active=tab},invalidate(){++moodReadEpoch;applyMoodTheme(null)}}`)(doc,{warm:'温暖',curious:'好奇',neutral:'平稳'},()=>true,onboarding,request)
 const state=mood=>({state:{enabled:true,layers:{status:'current',feelings:[{mood,intensity:10}]}}})
 const a=controls.refreshMoodTheme(),same=controls.refreshMoodTheme();assert.equal(requests.length,1);assert.equal(requests[0].url,'/emotion-state?view=current')
 controls.nav('life-agent');const b=controls.refreshMoodTheme();assert.equal(requests.length,2);assert.equal(requests[1].url,'/emotion-state')
 requests[1].resolve(state('warm'));await b;assert.equal(doc.documentElement.dataset.fishMood,'warm');const palette=JSON.stringify([...doc.documentElement.style.values]);
 requests[0].resolve(state('curious'));await Promise.all([a,same]);assert.equal(doc.documentElement.dataset.fishMood,'warm');assert.equal(JSON.stringify([...doc.documentElement.style.values]),palette)
 controls.nav('persona');const c=controls.refreshMoodTheme();assert.equal(requests.length,3)
 controls.invalidate();requests[2].resolve(state('curious'));await c;assert.equal(doc.documentElement.dataset.fishMood,undefined);assert.equal(doc.documentElement.style.values.size,0)
 controls.nav('home');const d=controls.refreshMoodTheme();requests[3].resolve(state('curious'));await d;assert.equal(doc.documentElement.dataset.fishMood,'curious')
 const e=controls.refreshMoodTheme();requests[4].reject(Error('offline'));await e;assert.equal(doc.documentElement.dataset.fishMood,undefined);assert.match(label.textContent,/暂不可读/);assert.equal(doc.documentElement.style.values.size,0)
})
