import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import vm from 'node:vm'
const src=readFileSync(new URL('../lib/management-console.js',import.meta.url),'utf8')
const html=readFileSync(new URL('../lib/management-console.html',import.meta.url),'utf8')
const block=src.slice(src.indexOf('  let cognitionView='),src.indexOf('  const loaders='))
function rig(platform){
 const elements=new Map(),requests=[],routes=[],controls=['roles','works','culture'].map(v=>({dataset:{cognitionView:v},hidden:false,setAttribute(){},addEventListener(type,fn){this.click=fn}}))
 function node(tag,textContent='',cls=''){return {tag,textContent,cls,hidden:false,dataset:{},children:[],isConnected:true,value:'',listeners:{},get lastElementChild(){return this.children.at(-1)},get childElementCount(){return this.children.length},appendChild(x){this.children.push(x);return x},replaceChildren(...x){this.children=x},setAttribute(k,v){this[k]=v},addEventListener(k,v){this.listeners[k]=v}}}
 const $=id=>{if(!elements.has(id))elements.set(id,node('div'));return elements.get(id)}
 const add=(p,...x)=>{for(const n of x.filter(Boolean))p.appendChild(n);return p}
 const data={localLifePlansRevision:'a',revision:2,study:{projects:[{id:1,title:'观察轮廓',goal:'学习画法',status:'active',reference:{label:'蓝猫',edition:'合成故事',aliases:['小蓝'],features:'蓝色圆脸'},frames:[{hash:'one',bvid:'BV1abc234567',times:[2]}],anchor:'one',artifact:{name:'猫画稿',version:1}},
 {id:2,title:'水波原理',goal:'观察潮汐',status:'active',step:{note:'水花形状'},sources:[]},{id:3,unreadable:true,title:'损坏档案'}]}}
 const legacy={entries:[{name:'另一角色',kind:'角色',meaning:'文字认识',confidence:'待核实',review_status:'approved',sources:[]},{name:'不批准',kind:'角色',review_status:'pending'}]}
 const context={active:'meme',onboarding:{},skillLearningView:null,navigationScope:{check(){}},tabAvailable:()=>true,platformUIReady:()=>platform,skillLearningIdentity:()=>context.identity,identity:'a',
 node,add,$,info:x=>node('p',x),mobileViewOnly:false,document:{querySelectorAll:()=>controls},run:fn=>fn(),switchTab:tab=>routes.push(tab),memeList:async()=>{},loadMemeLearning:async()=>{},
 request:async(path,body)=>{requests.push([path,body]);if(path.startsWith('/meme-memory'))return legacy;if(body)return {localLifePlansRevision:'a',revision:2,jpeg:'data'};return data}}
 const ui=vm.runInNewContext(block+'\n({load:loadCognition,render:renderCognition,clear:clearCognition,view:v=>cognitionView=v})',context)
 const flat=n=>[n.textContent,...n.children.flatMap(flat)].filter(Boolean)
 return {ui,context,requests,routes,$,flat,data}
}
test('first-level skills and cognition, old route maps to cognition, thought-first visible default',()=>{
 assert.match(html,/data-tab="skills"[^>]*>🧭 鱼鱼的技能/)
 assert.match(html,/data-tab="meme"[^>]*>📚 鱼鱼的认知/)
 assert.doesNotMatch(html,/<button[^>]*data-tab="meme"[^>]*>梗与网络文化/)
 assert.match(html,/<section id="panel-skills"[\s\S]*?id="skill-learning-panel"[\s\S]*?<\/section>/)
 assert.match(html,/data-life-plan-overview="thought" data-life-plan-filter="thought" aria-pressed="true"/)
 assert.match(src,/lifePlansFilter='thought'/)
 assert.match(src,/rawTab==='cognition'\?'meme'/)
})
test('role and work cards use real scoped rows, culture text retains uncertainty, deep link opens exact project',async()=>{
 const r=rig(true);await r.ui.load()
 assert.deepEqual(r.requests.map(v=>v[0]),['/local-skill-learning','/meme-memory?view=roles&offset=0&q='])
 const root=r.$('cognition-cards'),text=r.flat(root).join('\n')
 assert.match(text,/蓝猫/);assert.match(text,/另一角色[\s\S]*待核实[\s\S]*尚非视觉档案/);assert.doesNotMatch(text,/损坏档案|不批准|水波原理/)
 r.$('cognition-search').value='小蓝';r.ui.render()
 assert.equal(root.children.length,1)
 const jump=root.children[0].children.at(-1).children[0];jump.listeners.click()
 assert.deepEqual(r.routes,['skills']);assert.equal(r.context.skillLearningView.id,1)
 r.ui.view('works');r.$('cognition-search').value='潮汐';r.ui.render();assert.match(r.flat(root).join('\n'),/水波原理/)
})
test('local view never queries old platform culture; stale response is dismissed after identity rotation',async()=>{
 const r=rig(false);await r.ui.load()
 assert.deepEqual(r.requests.map(v=>v[0]),['/local-skill-learning'])
 assert.equal(r.$('cognition-culture-tab').hidden,true)
 let resolve;r.context.request=()=>new Promise(r=>resolve=r)
 const pending=r.ui.load();r.context.identity='new';r.ui.clear();resolve(r.data);await pending
 assert.equal(r.$('cognition-cards').children.length,0)
})

test('导航与权限刷新保持相同图标，移动只读可以筛选，写操作不进入豁免清单',()=>{
 assert.match(html,/data-tab="plans"[^>]*>💭 鱼鱼的想法/)
 assert.doesNotMatch(html,/#skills-open:before/)
 assert.doesNotMatch(src,/✦ (鱼鱼的想法|本地想法)/)
 assert.match(src,/localPlan\?'💭 本地想法':'💭 鱼鱼的想法'/)
 const selector=src.match(/const mobileReadOnlySelector='([^']+)'/)[1]
 assert.match(selector,/data-cognition-view/);assert.match(selector,/data-cognition-read/)
 for(const id of ['cognition-prev','cognition-next','culture-prev','culture-next'])
   assert.ok(selector.split(',').includes('#'+id))
 assert.doesNotMatch(selector,/cognition-create|adoptView/)
})
test('文化查询在服务端分页，先前的慢查询不能覆盖新搜索或跨身份展示',async()=>{
 const r=rig(true)
 const pending=[]
 const block2=vm.runInNewContext(block+'\n({load:loadCognition,search:searchCognitionText,clear:clearCognition})',{...r.context,request:async(path)=>{
   if(path==='/local-skill-learning')return r.data
   return new Promise(resolve=>pending.push({path,resolve}))
 }})
 const first=block2.load();await new Promise(resolve=>setImmediate(resolve))
 r.$('cognition-search').value='星星';const second=block2.search()
 const entry=name=>({name,meaning:'文字线索',kind:'角色',review_status:'approved'})
 assert.match(pending[1].path,/view=roles&offset=0&q=%E6%98%9F/)
 pending[1].resolve({entries:[entry('星星甲')],matched:2});await second
 pending[0].resolve({entries:[entry('星星错误')],matched:1});await first
 const root=r.$('cognition-cards')
 assert.match(r.flat(root).join(' '),/星星甲/);assert.doesNotMatch(r.flat(root).join(' '),/星星错误/)
 const page=block2.search(true)
 assert.match(pending[2].path,/offset=1/)
 pending[2].resolve({entries:[entry('星星乙')],matched:2});await page
 assert.match(r.flat(root).join(' '),/星星甲.*星星乙/)
 r.$('cognition-search').value='STRASSE';const folded=block2.search()
 pending[3].resolve({entries:[entry('Straße')],matched:1});await folded
 assert.match(r.flat(root).join(' '),/Straße/)
 const final=block2.search();r.context.identity='changed';block2.clear()
 pending[4].resolve({entries:[entry('星星丙')],matched:1});await final
 assert.equal(root.children.length,0)
})

test('档案只在可见时读取本机主图，按分格局部裁剪，视角可切换；失效回包不渲染',async()=>{
 const r=rig(false),row=r.data.study.projects[0],seen=[],draws=[],calls=[]
 row.frames[0].grid=[2,2];row.anchorCell=4;row.anchorRegion=[100,200,900,800]
 row.frames.push({hash:'another',bvid:'BV1234567890',portrait:{features:'背面'}})
 r.data.cognition={count:1,profiles:[{id:1}]}
 r.context.IntersectionObserver=class{
   constructor(cb){this.cb=cb}
   observe(target){seen.push(()=>this.cb([{target,isIntersecting:true}],this))}
   unobserve(){} disconnect(){}
 }
 const node=r.context.node
 r.context.node=(tag,...args)=>{
   const n=node(tag,...args)
   if(tag==='img')Object.assign(n,{naturalWidth:1000,naturalHeight:600,decode:async()=>{}})
   if(tag==='canvas')n.getContext=()=>({drawImage:(_, ...xy)=>draws.push(xy)})
   return n
 }
 let wrong=false
 r.context.request=async(path,body)=>{
   if(!body)return r.data
   assert.equal(path,'/local-skill-learning');assert.equal(body.op,'studyImage')
   assert.equal(body.localLifePlansRevision,'a');assert.equal(body.revision,2)
   calls.push(body.frame);return {localLifePlansRevision:'a',revision:wrong?3:2,jpeg:'fixture'}
 }
 await r.ui.load();assert.equal(calls.length,0);seen[0]();await new Promise(resolve=>setImmediate(resolve))
 assert.deepEqual(draws[0].slice(0,4),[550,360,400,180])
 const plate=r.$('cognition-cards').children[0].children[0]
 assert.match(r.flat(plate).join(' '),/已确认主参考/)
 await plate.children.at(-1).children[1].listeners.click()
 assert.deepEqual(calls,[1,2]);assert.match(r.flat(plate).join(' '),/补充视角/)
 wrong=true;await plate.children.at(-1).children[0].listeners.click()
 assert.equal(draws.length,2);assert.match(r.flat(plate).join(' '),/暂不可用/)
 r.ui.render();r.ui.clear();seen.at(-1)();assert.equal(calls.length,3)
})
test('只读手机端不为档案预览自动发出 POST；作品正文支持搜索',async()=>{
 const r=rig(false)
 r.context.mobileViewOnly=true
 r.context.IntersectionObserver=class{constructor(){assert.fail('should not read media')}}
 await r.ui.load()
 assert.match(r.flat(r.$('cognition-cards')).join(' '),/电脑端查看/)
 r.data.study.projects[0].artifact.body='海边的蓝脚印'
 r.ui.view('works');r.$('cognition-search').value='脚印';r.ui.render()
 assert.match(r.flat(r.$('cognition-cards')).join(' '),/猫画稿/)
 assert.equal(r.requests.length,1)
})

test('文化候选按名称搜索、展开来源与翻页，切换身份后旧翻页操作失效',async()=>{
 const r=rig(true),items=Array.from({length:14},(_,i)=>({
   name:'候选'+i,distinct:1,needed:3,ready:false,sources:[{bvid:'BV1N6xL6HEsz',evidence:'公开标题',evidence_type:'标题'}]
 }))
 const base=r.context.node
 const scope={...r.context,cognitionView:'culture',cognitionEpoch:2,cognitionScope:()=>true,badge(){},setLearningState(){},
   node:(...a)=>Object.assign(base(...a),{style:{}}),loadMemeLearning:async()=>({enabled:true,groupCount:14,eligibleCount:0,pending:14,pendingTitleHints:items}),
   request:async()=>({entries:[],counts:{},matched:0})}
 r.$('meme-list').append=()=>{}
 const list=vm.runInNewContext(src.slice(src.indexOf('  let cultureOffset='),src.indexOf('  const editMeme='))+'\nmemeList',scope)
 await list()
 const body=r.$('meme-title-hints-list'),more=r.$('hint-more')
 assert.equal(body.children.length,12);assert.equal(more.hidden,false)
 assert.match(r.flat(body).join(' '),/还差 2 个.*公开标题/)
 more.onclick();assert.equal(body.children.length,14);assert.equal(more.hidden,true)
 await list();r.context.identity='changed';more.onclick();assert.equal(body.children.length,12)
 r.$('meme-search').value='候选13';await list()
 assert.equal(body.children.length,1);assert.equal(r.$('meme-title-hints').open,true)
})

test('未确认的主会话参考可搜索、不可冒充已确认角色，缺图有独立状态',async()=>{
 const {ui,data,$,flat}=rig(false)
 data.study.projects=[{id:9,title:'绘画课题',goal:'辨识',status:'active',sessionCandidate:{label:'圆耳兔',features:'一对圆耳'}},
  {id:10,title:'练习',goal:'观察两只小蛙',status:'active',sessionPictureRequested:true}]
 await ui.load()
 const text=()=>flat($('cognition-cards')).join(' ')
 assert.match(text(),/一对圆耳/);assert.match(text(),/尚无原图/)
 $('cognition-search').value='圆耳兔';ui.render()
 assert.match(text(),/待核对/);assert.doesNotMatch(text(),/小蛙/)
 $('cognition-filter').value='confirmed';ui.render();assert.doesNotMatch(text(),/圆耳兔/)
})

test('文字角色只带名称，已关联图可按图上特征检索并定位到原课题资料',async()=>{
 const r=rig(true),root=r.$('cognition-cards')
 const all=n=>[n,...n.children.flatMap(all)]
 Object.assign(r.data.study,{enabled:true,sessionImages:true,visualRecognition:true,inbox:true})
 r.data.study.projects[0].localViews=[{features:'银杏发卡'}]
 await r.ui.load()
 all(root).find(b=>b.textContent==='沿用名称建立形象档案').listeners.click()
 assert.deepEqual({...r.context.skillLearningView.draft},{name:'另一角色',kind:'role'})
 r.$('cognition-search').value='银杏发卡';r.ui.render()
 assert.equal(root.children.length,1)
 all(root).find(b=>b.textContent==='补图与核对外形').listeners.click()
 assert.equal(r.context.skillLearningView.id,1)
 assert.equal(r.context.skillLearningView.section,'sources')
})

test('试读只选本机声音，不提供时不调用远程，未确认原版本不回放',async()=>{
 const r=rig(false),ctx=r.context,voices=[],played=[],calls=[]
 Object.assign(ctx,{mobileViewOnly:false,identity:'v1',revision:4,visible:()=>true,
   study:{enabled:true,sketch:true},caption:ctx.info,button:(label,click)=>Object.assign(ctx.node('button',label),{click}),
   window:{speechSynthesis:{getVoices:()=>voices,speak:u=>played.push(u)}},
   SpeechSynthesisUtterance:class {constructor(text){this.text=text}},
   request:async(p,b)=>{calls.push(b);return {revision:3,localLifePlansRevision:'v1',data:'stale'}}})
 const show=vm.runInNewContext(src.slice(src.indexOf('    const showTimeline='),src.indexOf('    const showStep='))+'\nshowTimeline',ctx)
 const box=ctx.node('div'),timeline={totalMs:900,fast:[],repeated:[],limits:{},spans:[{start:0,end:900,chars:2}],cues:[{text:'小桥',ms:900,lines:[[[1,1],[2,2]]]}]}
 show(box,timeline,{id:9,stepEntry:2})
 const all=n=>[n,...n.children.flatMap(all)]
 const say=all(box).find(b=>b.textContent.includes('本机试读')).click
 voices.push({lang:'zh-CN',localService:false});await say();assert.equal(played.length,0)
 voices.push({lang:'zh-CN',localService:true});await say();assert.equal(played[0].voice,voices[1]);assert.equal(played[0].text,'小桥')
 await all(box).find(b=>b.textContent==='回放逐帧动图').click()
 assert.equal(calls[0].entry,2);assert.equal(all(box).some(n=>n.tag==='img'),false)
})

test('已确认的参考仍可检索，其自身冲突、未查完及待补视角须进入待核对',async()=>{
 const r=rig(false),row=r.data.study.projects[0],root=r.$('cognition-cards')
 row.recognitionView={subjects:[{features:'外形',doubt:'版本待定'}],scan:{subject:1,checked:1,total:2,matches:[{id:2,label:'另一形象',state:'conflict'}]}}
 await r.ui.load()
 r.$('cognition-filter').value='check';r.ui.render()
 assert.equal(root.children.length,1)
 assert.match(r.flat(root).join(' '),/有待复核线索/)
 assert.match(r.flat(root).join(' '),/视角冲突/)
 row.recognitionView.scan={subject:1,checked:2,total:2,matches:[{id:2,label:'另一形象',state:'similar',pendingViews:[2]}]}
 r.ui.render();assert.equal(root.children.length,1)
 row.recognitionView.scan.matches=[{id:2,label:'另一形象',state:'excluded'}]
 r.ui.render();assert.doesNotMatch(r.flat(root).join(' '),/蓝猫/)
 r.$('cognition-filter').value='confirmed';r.ui.render();assert.match(r.flat(root).join(' '),/蓝猫/)
})

test('同名的文字、候选与不同版本共用标题，来源和筛选结果各自独立',async()=>{
 const {ui,data,$,flat}=rig(true),root=$('cognition-cards')
 data.study.projects=[
  {id:7,title:'外形',status:'active',sessionCandidate:{label:'另一角色',features:'长尾'}},
  {id:9,title:'绘制',status:'active',reference:{label:'另一角色',edition:'动画版',features:'短尾'}},
  {id:10,title:'无标题',status:'active',roleLead:'其他名字'}]
 await ui.load()
 assert.equal(root.children.length,2)
 const group=root.children[0],text=flat(group).join(' ')
 assert.equal(group.children.filter(n=>n.tag==='h3').length,1)
 for(const s of ['同名资料 · 3 份','长尾','短尾','文字认识','动画版'])assert.ok(text.includes(s))
 assert.deepEqual(group.children.filter(n=>n.dataset.project).map(n=>n.dataset.project),['7','9'])
 $('cognition-filter').value='confirmed';ui.render()
 assert.doesNotMatch(flat(root).join(' '),/长尾|文字认识|同名资料/)
 $('cognition-filter').value='text';ui.render()
 assert.match(flat(root).join(' '),/文字认识/);assert.doesNotMatch(flat(root).join(' '),/长尾|短尾/)
 $('cognition-filter').value='all';$('cognition-search').value='其他名字';ui.render()
 assert.equal(root.children.length,1);assert.equal(root.children[0].dataset.project,'10')
})

test('按同名组翻页，筛选回到首页，搜索后不显示已翻过的旧卡',async()=>{
 const {ui,data,$,flat}=rig(false)
 data.study.projects=Array.from({length:26},(_,i)=>({id:i+1,title:'练习'+i,status:'active',reference:{label:'角色'+(i===25?0:i),features:'特征'+i}}))
 await ui.load()
 const root=$('cognition-cards')
 assert.equal(root.children.length,12)
 assert.ok(flat(root).join('').includes('同名资料 · 2 份'))
 $('cognition-next').listeners.click()
 assert.equal(root.children.length,12)
 $('cognition-next').listeners.click()
 assert.equal(root.children.length,1)
 assert.equal($('cognition-next').disabled,true)
 $('cognition-filter').listeners.change()
 assert.equal($('cognition-prev').disabled,true)
 $('cognition-next').listeners.click()
 $('cognition-search').value='特征25'
 $('cognition-search').listeners.input()
 assert.equal(root.children.length,1)
 assert.equal($('cognition-pager').hidden,true)
 assert.match(flat(root).join(''),/角色0/)
})
test('跨文化库批次的半页先补足，重复加载和失败恢复不跳过新条目',async()=>{
 const {ui,data,$,flat,context}=rig(true)
 data.study.projects=[]
 const all=Array.from({length:62},(_,i)=>({name:'资料'+(i+1),kind:'角色',review_status:'approved',meaning:'已审核'}))
 let failed=false
 context.request=async path=>{
   if(path==='/local-skill-learning')return data
   const offset=Number(new URL(path,'https://localhost').searchParams.get('offset'))
   if(offset===50&&!failed){failed=true;throw Error()}
   return {matched:all.length,entries:all.slice(offset,offset+50)}
 }
 await ui.load()
 const next=()=>$('cognition-next').listeners.click()
 const root=$('cognition-cards')
 for(let i=0;i<4;i++)next()
 assert.equal(root.children.length,2)
 await next()
 assert.equal($('cognition-next').textContent,'重试加载')
 await next()
 assert.equal(root.children.length,12)
 assert.match(flat(root).join(''),/资料51/)
 next()
 assert.equal(root.children.length,2)
 assert.match(flat(root).join(''),/资料62/)
})

test('池视图独立降级、切换身份丢弃旧响应、本地模式不读平台池',async()=>{
 const r=rig(true),text=()=>r.flat(r.$('reflection-pools')).join(' ')
 r.ui.view('pools')
 let release
 r.context.request=async path=>{
   if(path.includes('integration-status'))throw Error('offline')
   if(path==='/meme-learning')return {ok:true,pending:2,pendingTitleHints:[{name:'跨视频练习',distinct:2,ready:true}]}
   return r.data
 }
 await r.ui.load()
 assert.match(text(),/跨视频练习/)
 assert.match(text(),/暂时无法核对/)
 r.context.request=async path=>path==='/meme-learning'?new Promise(resolve=>{release=resolve}):r.data
 const next=r.ui.load()
 r.context.identity='b'
 release({ok:true,pendingTitleHints:[{name:'旧账号'}]})
 await next
 assert.doesNotMatch(text(),/旧账号|跨视频练习/)
 const local=rig(false)
 local.ui.view('pools');await local.ui.load()
 assert.deepEqual(local.requests.map(x=>x[0]),['/local-skill-learning'])
 assert.match(local.flat(local.$('reflection-pools')).join(' '),/本地模式/)
})
