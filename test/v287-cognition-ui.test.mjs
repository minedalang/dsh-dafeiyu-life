import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import vm from 'node:vm'
const src=readFileSync(new URL('../lib/management-console.js',import.meta.url),'utf8')
const html=readFileSync(new URL('../lib/management-console.html',import.meta.url),'utf8')
const block=src.slice(src.indexOf('  let cognitionView='),src.indexOf('  const loaders='))
function rig(platform){
 const elements=new Map(),requests=[],routes=[],controls=['roles','works','culture'].map(v=>({dataset:{cognitionView:v},hidden:false,setAttribute(){},addEventListener(type,fn){this.click=fn}}))
 function node(tag,textContent='',cls=''){return {tag,textContent,cls,hidden:false,dataset:{},children:[],isConnected:true,value:'',listeners:{},get childElementCount(){return this.children.length},appendChild(x){this.children.push(x);return x},replaceChildren(...x){this.children=x},setAttribute(k,v){this[k]=v},addEventListener(k,v){this.listeners[k]=v}}}
 const $=id=>{if(!elements.has(id))elements.set(id,node('div'));return elements.get(id)}
 const add=(p,...x)=>{for(const n of x.filter(Boolean))p.appendChild(n);return p}
 const data={localLifePlansRevision:'a',revision:2,study:{projects:[{id:1,title:'观察轮廓',goal:'学习画法',status:'active',reference:{label:'蓝猫',edition:'合成故事',aliases:['小蓝'],features:'蓝色圆脸'},frames:[{hash:'one',bvid:'BV1abc234567',times:[2]}],anchor:'one',artifact:{name:'猫画稿',version:1}},
 {id:2,title:'水波原理',goal:'观察潮汐',status:'active',step:{note:'水花形状'},sources:[]},{id:3,unreadable:true,title:'损坏档案'}]}}
 const legacy={entries:[{name:'另一角色',kind:'角色',meaning:'文字认识',confidence:'待核实',review_status:'approved',sources:[]},{name:'不批准',kind:'角色',review_status:'pending'}]}
 const context={active:'meme',onboarding:{},studioView:null,navigationScope:{check(){}},tabAvailable:()=>true,platformUIReady:()=>platform,workbenchIdentity:()=>context.identity,identity:'a',
 node,add,$,info:x=>node('p',x),mobileViewOnly:false,document:{querySelectorAll:()=>controls},run:fn=>fn(),switchTab:tab=>routes.push(tab),memeList:async()=>{},loadMemeLearning:async()=>{},
 request:async(path,body)=>{requests.push([path,body]);if(path.startsWith('/meme-memory'))return legacy;if(body)return {localLifePlansRevision:'a',revision:2,jpeg:'data'};return data}}
 const ui=vm.runInNewContext(block+'\n({load:loadCognition,render:renderCognition,clear:clearCognition,view:v=>cognitionView=v})',context)
 const flat=n=>[n.textContent,...n.children.flatMap(flat)].filter(Boolean)
 return {ui,context,requests,routes,$,flat,data}
}
test('first-level workbench and cognition, old route maps to cognition, thought-first visible default',()=>{
 assert.match(html,/data-tab="workbench"[^>]*>自由工作台/)
 assert.match(html,/data-tab="meme"[^>]*>鱼鱼的认知/)
 assert.doesNotMatch(html,/<button[^>]*data-tab="meme"[^>]*>梗与网络文化/)
 assert.match(html,/<section id="panel-workbench"[\s\S]*?id="workbench-panel"[\s\S]*?<\/section>/)
 assert.match(html,/data-life-plan-overview="thought" data-life-plan-filter="thought" aria-pressed="true"/)
 assert.match(src,/lifePlansFilter='thought'/)
 assert.match(src,/rawTab==='cognition'\?'meme'/)
})
test('role and work cards use real scoped rows, culture text retains uncertainty, deep link opens exact project',async()=>{
 const r=rig(true);await r.ui.load()
 assert.deepEqual(r.requests.map(v=>v[0]),['/local-workbench','/meme-memory?q='])
 const root=r.$('cognition-cards'),text=r.flat(root).join('\n')
 assert.match(text,/蓝猫/);assert.match(text,/另一角色[\s\S]*待核实[\s\S]*尚非视觉档案/);assert.doesNotMatch(text,/损坏档案|不批准|水波原理/)
 r.$('cognition-search').value='小蓝';r.ui.render()
 assert.equal(root.children.length,1)
 const jump=root.children[0].children.at(-1).children[0];jump.listeners.click()
 assert.deepEqual(r.routes,['workbench']);assert.equal(r.context.studioView.id,1)
 r.ui.view('works');r.$('cognition-search').value='潮汐';r.ui.render();assert.match(r.flat(root).join('\n'),/水波原理/)
})
test('local view never queries old platform culture; stale response is dismissed after identity rotation',async()=>{
 const r=rig(false);await r.ui.load()
 assert.deepEqual(r.requests.map(v=>v[0]),['/local-workbench'])
 assert.equal(r.$('cognition-culture-tab').hidden,true)
 let resolve;r.context.request=()=>new Promise(r=>resolve=r)
 const pending=r.ui.load();r.context.identity='new';r.ui.clear();resolve(r.data);await pending
 assert.equal(r.$('cognition-cards').children.length,0)
})
