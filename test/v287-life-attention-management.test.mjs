import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import vm from 'node:vm'

const js=readFileSync(new URL('../lib/management-console.js',import.meta.url),'utf8')
const html=readFileSync(new URL('../lib/management-console.html',import.meta.url),'utf8')
const slice=(start,end)=>{const a=js.indexOf(start),b=js.indexOf(end,a);assert.ok(a>=0&&b>a);return js.slice(a,b)}
const date=Date.parse('2026-11-01T09:30:00Z')
const row=(text,updatedAt=date)=>({id:text,text,createdAt:date,updatedAt})
const present={state:'current',text:'<img onerror=alert(1)>潮汐的疑问',at:date,phase:'experience',receipt:'restored'}
const response=(retainedThoughts=[],instantThought={state:'none'})=>({ok:true,retainedThoughts,instantThought})
function fixture(){
 const ids=new Map(),nodes=[]
 const createElement=tag=>{
  const item={tag,textContent:'',className:'',children:[],hidden:false,value:'',style:{},attrs:{},
   appendChild(c){this.children.push(c);return c},append(...c){this.children.push(...c)},replaceChildren(...c){this.children=c},
   setAttribute(k,v){this.attrs[k]=v}};
  nodes.push(item);return item
 }
 const $=id=>{if(!ids.has(id))ids.set(id,createElement('div'));return ids.get(id)}
 const written=[],reads=[],pending=[],drafts=new Set(),timers=[];
 const context={document:{createElement,hidden:false},$,active:'plans',onboarding:{capabilities:{active:{persona:false}}},
  localPlansAvailable:()=>false,loadOwnerTodos:async()=>{},loadLifeOpportunities:async()=>{},refreshStudyActivity:null,platformUIReady:()=>true,tabAvailable:()=>true,settingDrafts:drafts,settingDraftTracker:{committed(){}},navigationScope:null,
  request:(path,body,options)=>new Promise((resolve,reject)=>{reads.push({path,body,options});pending.push({resolve,reject})}),
  btn:(label,click,kind)=>{const e=createElement('button');e.textContent=label;e.click=click;e.className=kind;return e},
  confirmAction:async()=>true,message:v=>written.push(v),setTimeout:fn=>{timers.push(fn);return timers.length}}
 const scope={cancelled:false,loading:false,check(){if(this.cancelled)throw Error('cancelled')}}
 context.navigationScope=scope
 const code=slice('  const node=','  const btn=')+
  slice('  const createLifePanoramaProjection=','  const lifeFlowReceiptLabel=')+
  slice('  let lifeInnerRead=0,','  const renderLifeChoiceCoverage=')+
  slice('  const interestStageInfo=','  const ownerContactPresets=')+
  slice('  let lifeStream=null,lifeStreamDebounce=null;','  const lifeReconcileTimer=')
 const api=vm.runInNewContext(code+'\n;({loadLifeAttention,clearLifeAttention,renderInterests,refreshVisibleLifeThoughts,scheduleLifeChange,flushLifeChanges})',context)
 const text=el=>[el.textContent,...el.children.map(text)].join('\n')
 return {api,context,scope, $,reads,pending,nodes,drafts,timers,text}
}

test('plans panel separates four sources, retains stable old controls and links actual life flow and local-only thoughts',()=>{
 const memory=html.slice(html.indexOf('<section id="panel-life"'),html.indexOf('<section id="panel-life-agent"'))
 const panel=html.split('<section id="panel-plans"')[1].split('<section id="panel-')[0]
 assert.doesNotMatch(memory,/id="life-interest-section"/)
 assert.doesNotMatch(js,/自动缩放/)
 const ids=['life-interest-section','life-attention-current','life-attention-retained','life-selection-history','main-interests-list','life-curiosity-review','life-owner-suggestions','core-interest-topics','core-interest-save']
 for(const id of ids)assert.equal(panel.split('id="'+id+'"').length-1,1,id)
 assert.ok(ids.every((id,i)=>!i||panel.indexOf('id="'+id+'"')>panel.indexOf('id="'+ids[i-1]+'"')))
 assert.match(panel,/id="life-selection-history"[\s\S]*?不分配搜索位置/)
 assert.match(panel,/data-open-tab="life-agent" data-open-anchor="life-panorama"/)
 assert.match(memory,/id="memory-local-attention-link"[^>]+data-open-tab="plans"[^>]+hidden/)
 assert.match(js,/memory-local-attention-link'\)\.hidden=!localPlan/)
 assert.match(js,/mobileReadOnlySelector=.*#life-attention-refresh/)
 assert.doesNotMatch(js,/mobileReadOnlySelector=.*#core-interest-save/)
 assert.doesNotMatch(panel,/念头与行动线索/)
 assert.match(panel,/<details id="life-attention-changes"[^>]*>\s*<summary>回看想法/)
 assert.match(panel,/<select id="life-attention-filter"><option value="updates">/)
 assert.doesNotMatch(html.split('id="life-behavior-tree"')[1].split('</section>')[0],/life-inner-receipt/)
 assert.match(html,/自主意愿与保存证据<\/summary>\s*<p id="life-inner-receipt"/)
})

test('real private projection preserves natural text and exact times, orders live retained thoughts, and distinguishes release from unavailable',async()=>{
 const {api,scope,$,reads,pending,text,nodes}=fixture()
 const oldest=row('过去真实留下的问题'),revised=row('修订后的想法',date+1000)
 let p=api.loadLifeAttention({},scope)
 assert.equal(reads[0].path,'/life-opportunities?view=thoughts');assert.equal(reads[0].body,undefined)
 pending.shift().resolve(response([oldest,revised],present));await p
 assert.equal($('life-attention-current').children[0].children[0].textContent,present.text)
 assert.match(text($('life-attention-current')),/真实经历之后/)
 assert.match($('life-attention-current-status').textContent,/同一会话重启恢复/)
 assert.deepEqual($('life-attention-retained').children.map(n=>n.children[0].textContent),[revised.text,oldest.text])
 assert.match(text($('life-attention-retained').children[0]),/最近修订/)
 assert.equal(nodes.some(n=>n.tag==='img'),false)
 p=api.loadLifeAttention({},scope);pending.shift().resolve(response([revised],{state:'released',restartClearPending:true}));await p
 assert.equal($('life-attention-current').children.length,0);assert.match($('life-attention-current-status').textContent,/主动放下.*尚待清理/)
 assert.equal($('life-attention-retained').children.length,1)
 p=api.loadLifeAttention({},scope);pending.shift().resolve(response([],{state:'unavailable',text:'不能显示的正文'}));await p
 assert.equal($('life-attention-current').children.length,0);assert.match($('life-attention-current-status').textContent,/暂不可读/)
 assert.match($('life-attention-retained-status').textContent,/当前没有保留想法/)
 assert.doesNotMatch(text($('life-attention-current')),/不能显示/)
})

test('private read failure, incomplete rows, stale and revoked navigation never resurrect an older projection',async()=>{
 const {api,scope,$,reads,pending,context}=fixture()
 let p=api.loadLifeAttention({},scope);pending.shift().resolve(response([row('此前内容')],present));await p
 const old=api.loadLifeAttention({},scope),recent=api.loadLifeAttention({},scope)
 const before=pending.shift(),after=pending.shift();after.reject(Error('scope changed'));await recent
 before.resolve(response([row('已失效')],present));await old
 assert.equal($('life-attention-retained').children.length,0);assert.match($('life-attention-retained-status').textContent,/不展示旧记录/)
 p=api.loadLifeAttention({},scope);pending.shift().resolve(response([{...row('不完整'),updatedAt:date-1}],present));await p
 assert.equal($('life-attention-current').children.length,0);assert.match($('life-attention-retained-status').textContent,/暂时无法读取/)
 p=api.loadLifeAttention({},scope);context.active='home';api.clearLifeAttention('尚未读取');pending.shift().resolve(response([row('切页后到达')],present));await p
 assert.equal($('life-attention-retained').children.length,0)
 context.active='plans';context.tabAvailable=()=>false;const count=reads.length
 await api.loadLifeAttention({},scope);assert.equal(reads.length,count);assert.equal($('life-attention-flow-link').hidden,true)
 assert.match($('life-attention-current-status').textContent,/作用域不可用/)
})

test('existing life SSE single flight also serves plans attention without duplicate history/config/model requests',async()=>{
 const {api,scope,reads,pending,context,timers,$}=fixture()
 const running=api.refreshVisibleLifeThoughts(scope)
 api.scheduleLifeChange('plans');api.scheduleLifeChange('timeline')
 assert.equal(timers.length,1);timers.shift()()
 assert.equal(reads.length,1)
 pending.shift().resolve(response([row('保留')],present))
 await new Promise(resolve=>setImmediate(resolve))
 assert.equal(reads.length,2)
 pending.shift().resolve(response([],{state:'released'}));await running
 assert.equal($('life-attention-retained').children.length,0)
 assert.ok(reads.every(r=>r.path==='/life-opportunities?view=thoughts'&&r.body===undefined&&r.options.background===true))
 context.document.hidden=true;await api.refreshVisibleLifeThoughts(scope);assert.equal(reads.length,2)
})

test('historical selection and owner suggestions are independently read; reloading records preserves an edited suggestion',async()=>{
 const {api,scope, $,pending,text,drafts,reads}=fixture()
 const data={entries:[{topic:'历史选看主题',stage:'stable',rolling90:12,days90:5,history:[]}],
  curiosity:{candidates:[{topic:'标题线索',bvid:'BV1abcdefghj',at:date,count:1,days:1,stage:'first-contact'}],dismissed:[]}}
 const cfg={config:{coreInterestTopics:'["主人建议"]'}}
 let p=api.renderInterests(scope);pending.shift().resolve(data);pending.shift().resolve(cfg);await p
 assert.match(text($('main-interests-list')),/历史选看主题/)
 assert.match(text($('main-interests-list')),/不是兴趣强弱分数/)
 assert.equal($('core-interest-topics').value,'主人建议')
 assert.equal($('life-attention-retained').children.length,0)
 assert.match(text($('core-interest-list')),/主人建议/)
 const card=$('main-interests-list').children[0],more=card.children.find(c=>c.tag==='details')
 assert.equal(more.children[0].tag,'summary');assert.ok(more.children.some(c=>c.attrs.role==='progressbar'))
 drafts.add('core-interest-save');$('core-interest-topics').value='还没保存的编辑'
 p=api.renderInterests(scope);pending.shift().reject(Error('history unavailable'));pending.shift().resolve(cfg);await p
 assert.equal($('main-interests-list').children.length,0);assert.match($('life-selection-history-status').textContent,/暂不可读/)
 assert.equal($('core-interest-topics').value,'还没保存的编辑')
 p=api.renderInterests(scope);pending.shift().resolve(data);pending.shift().reject(Error('config unavailable'));await p
 assert.match(text($('main-interests-list')),/历史选看主题/)
 assert.equal($('core-interest-topics').value,'还没保存的编辑')
 assert.match($('core-interest-status').textContent,/暂不可读/)
 assert.ok(reads.every(r=>r.body===undefined))
})

test('attention filter uses an explicit retained reference with a matching result, never a coincident timestamp',async()=>{
 const {api,scope,$,pending,text}=fixture(),ref='a'.repeat(16)
 const load=api.loadLifeAttention({},scope)
 const events=[{type:'model-choice',at:date,thoughtLink:'retained',retainedRef:ref,action:'talk_to_owner'},{type:'execution-result',at:date+1,action:'talk_to_owner',result:'owner-chat-queued'}]
 pending.shift().resolve({...response([{...row('有准确关联',date+2),ref},{...row('只有同一时刻'),ref:'b'.repeat(16)}]),relations:[{thoughtFlow:{events}}]})
 await load
 const select=$('life-attention-filter'),list=$('life-attention-retained')
 assert.match($('life-attention-counts').textContent,/1 条修订 · 1 条关联/)
 select.value='updates';select.onchange();assert.equal(list.children.length,1)
 select.value='linked';select.onchange()
 assert.equal(list.children.length,1);assert.match(text(list),/已交接，送达待核实.*修订前/)
 select.value='changed';select.onchange();assert.equal(list.children.length,1)
 api.clearLifeAttention('切换');assert.equal(select.onchange,null)
})

test('主会话变更送达实际打开的工作台和认知页，切页后放弃旧响应',async()=>{
 const {api,context,scope,reads,pending}=fixture()
 let feed=0,reload=0,cleared=0
 Object.assign(context,{active:'skills',refreshStudyActivity:async s=>{assert.equal(s,scope);feed++},
  cognitionView:'roles',cognitionScope:()=>context.active==='meme',cognitionData:{verified:true,revision:1,identity:'current'},
  loadCognition:async()=>{reload++},clearCognition:()=>{cleared++}})
 const change=()=>{api.scheduleLifeChange('plans');return api.flushLifeChanges()}
 await change();assert.equal(feed,1);assert.equal(reads.length,0)
 context.active='meme'
 let p=change();assert.equal(reads.at(-1).path,'/local-skill-learning?activity=1')
 pending.shift().resolve({revision:2,localLifePlansRevision:'current'});await p;assert.equal(reload,1)
 p=change();pending.shift().resolve({revision:2,localLifePlansRevision:'other'});await p;assert.equal(cleared,1)
 p=change();context.active='life';pending.shift().resolve({revision:3,localLifePlansRevision:'current'});await p
 assert.equal(reload,1);assert.equal(feed,1)
})
