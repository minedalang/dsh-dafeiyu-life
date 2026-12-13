import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
const js=readFileSync(new URL('../lib/management-console.js',import.meta.url),'utf8').replace(/\r\n/g,'\n')
const html=readFileSync(new URL('../lib/management-console.html',import.meta.url),'utf8')
const slice=(a,b)=>{const from=js.indexOf(a),to=js.indexOf(b,from+1);assert.ok(from>=0&&to>from);return js.slice(from,to)}
const tick=()=>new Promise(r=>setImmediate(r))
function harness({ignoreAbort=false,guidePreview=false}={}){
  const pending=[],indicator={hidden:true};let clock=1000;
  const app=runInNewContext(slice('  const createPageReadScope=','  // A save assistant')+'\n({request,createPageReadScope,setCurrent:s=>navigationScope=s,count:()=>pendingRequests})',{
    guidePreview,AbortController,setTimeout,clearTimeout,Date:{now:()=>clock},API:'',pendingRequests:0,saveWriteCount:0,mobileViewOnly:false,$:()=>indicator,
    fetch:(path,options)=>new Promise((resolve,reject)=>{
      const row={path,options,aborted:false,respond(data={ok:true}){resolve({ok:true,status:200,json:async()=>data})},reject};pending.push(row);
      options.signal?.addEventListener('abort',()=>{row.aborted=true;if(!ignoreAbort)reject(Object.assign(Error('aborted'),{name:'AbortError'}))},{once:true});
    })
  });return {...app,pending,indicator,advance:ms=>clock+=ms};
}
test('guide preview cannot dispatch reads or writes',async()=>{
 const h=harness({guidePreview:true});await assert.rejects(h.request('/config'),/预览不连接/);await assert.rejects(h.request('/config',{enabled:true}),/预览不连接/);assert.equal(h.pending.length,0);assert.equal(h.count(),0);
});
test('navigation aborts in-flight GETs and discards queued reads; a fresh page has its own capacity',async()=>{
 const h=harness(),old=h.createPageReadScope();h.setCurrent(old);
 const work=Array.from({length:9},(_,i)=>h.request('/old/'+i,undefined,{pageScope:old}));const settled=Promise.allSettled(work);
 await tick();assert.equal(h.pending.length,4);assert.equal(h.count(),4);
 old.cancel();const current=h.createPageReadScope();h.setCurrent(current);const fresh=h.request('/fresh',undefined,{pageScope:current});await tick();
 assert.equal(h.pending.filter(x=>x.path.startsWith('/old/')).length,4);assert.ok(h.pending.slice(0,4).every(x=>x.aborted));
 h.pending.at(-1).respond({ok:true,page:'fresh'});assert.equal((await fresh).page,'fresh');
 assert.ok((await settled).every(x=>x.status==='rejected'&&x.reason.name==='PageReadCancelled'));assert.equal(h.count(),0);assert.equal(h.indicator.hidden,true);
});
test('late GET response from transport ignoring abort cannot settle into old loader',async()=>{
 const h=harness({ignoreAbort:true}),s=h.createPageReadScope();let rendered=false;
 const p=h.request('/late',undefined,{pageScope:s}).then(()=>rendered=true);const settled=assert.rejects(p,e=>e.name==='PageReadCancelled');await tick();s.cancel();h.pending[0].respond();await settled;assert.equal(rendered,false);assert.equal(h.indicator.hidden,true);
});
test('only allowlisted reads share a brief per-visit cache; clone values, evict failed reads, and invalidate after writes',async()=>{
 const h=harness(),s=h.createPageReadScope();h.setCurrent(s);
 const a=h.request('/config',undefined,{pageScope:s}),b=h.request('/config',undefined,{pageScope:s});await tick();assert.equal(h.pending.length,1);h.pending[0].respond({ok:true,config:{value:1}});const [one,two]=await Promise.all([a,b]);one.config.value=9;assert.equal(two.config.value,1);
 assert.equal((await h.request('/config',undefined,{pageScope:s})).config.value,1);assert.equal(h.pending.length,1);
 const write=h.request('/config',{value:2});await tick();assert.equal(h.pending.at(-1).options.method,'POST');h.pending.at(-1).respond();await write;
 const after=h.request('/config',undefined,{pageScope:s});await tick();h.pending.at(-1).respond({ok:true,config:{value:2}});await after;assert.equal(h.pending.length,3);
 h.advance(801);const expired=h.request('/config',undefined,{pageScope:s});await tick();const rejected=assert.rejects(expired,/failure/);h.pending.at(-1).reject(Error('failure'));await rejected;
 const retry=h.request('/config',undefined,{pageScope:s});await tick();h.pending.at(-1).respond();await retry;assert.equal(h.pending.length,5);
 const next=h.createPageReadScope();const newRead=h.request('/config',undefined,{pageScope:next});await tick();h.pending.at(-1).respond();await newRead;assert.equal(h.pending.length,6);
 const dynamic=[h.request('/dynamic',undefined,{pageScope:next}),h.request('/dynamic',undefined,{pageScope:next})];await tick();assert.equal(h.pending.length,8);h.pending.slice(-2).forEach(x=>x.respond());await Promise.all(dynamic);
});
test('already dispatched user POST is not aborted by navigation, including legacy scoped read-only POST',async()=>{
 const h=harness(),s=h.createPageReadScope();h.setCurrent(s);
 const save=h.request('/config',{enabled:true}),read=h.request('/data-backup/list',{}, {pageScope:s});const checked=assert.rejects(read,e=>e.name==='PageReadCancelled');await tick();s.cancel();assert.ok(h.pending.every(x=>!x.aborted));h.pending.forEach(x=>x.respond());assert.equal((await save).ok,true);await checked;assert.equal(h.indicator.hidden,true);
});
test('disclosure and viewport loads are deferred once per visit; observers/listeners are released on cancellation',async()=>{
 const calls=[],observers=[],listeners=new Map();const detail={open:false,tagName:'DETAILS',addEventListener(n,f){listeners.set(n,f)},removeEventListener(n){listeners.delete(n)}};
 class IO{constructor(cb){this.cb=cb;this.disconnected=false;observers.push(this)}observe(){}disconnect(){this.disconnected=true}}
 const {createPageReadScope,deferPageSection}=runInNewContext(slice('  const createPageReadScope=','  const request=async')+slice('  const deferPageSection=','  const loadLifeMemory=')+'\n({createPageReadScope,deferPageSection})',{AbortController,IntersectionObserver:IO,message(){}});
 const s=createPageReadScope();deferPageSection(s,detail,()=>calls.push('detail'),{disclosure:true});await tick();assert.deepEqual(calls,[]);
 detail.open=true;listeners.get('toggle')();await tick();assert.deepEqual(calls,['detail']);assert.equal(listeners.has('toggle'),false);
 deferPageSection(s,detail,()=>calls.push('viewport'));assert.equal(observers.length,1);observers[0].cb([{isIntersecting:false}]);await tick();assert.deepEqual(calls,['detail']);observers[0].cb([{isIntersecting:true}]);await tick();assert.deepEqual(calls,['detail','viewport']);assert.equal(observers[0].disconnected,true);
 detail.open=false;deferPageSection(s,detail,()=>calls.push('unexpected'),{disclosure:true});deferPageSection(s,detail,()=>calls.push('unexpected'));s.cancel();assert.equal(listeners.has('toggle'),false);assert.equal(observers[1].disconnected,true);observers[1].cb([{isIntersecting:true}]);await tick();assert.deepEqual(calls,['detail','viewport']);
});
test('automatic memory entry omits other tabs and defers hidden panels; user transactions retain existing handlers',()=>{
 const load=slice('  const loadLifeMemory=','  $(\'main-life-refresh\')');assert.doesNotMatch(load,/loadLifeNowTimeline|loadOwnerTodos|loadLifeOpportunities|renderLifeTimeline/);assert.match(load,/deferPageSection\(pageScope,\$\('life-reflection-details'\)/);assert.match(load,/deferPageSection\(pageScope,\$\('neural-recall-board'\)/);
 assert.match(js,/await request\('\/disaster-restore\/schedule',\{/);assert.match(js,/await request\('\/config',payload\)/);assert.match(html,/content-visibility:auto;contain-intrinsic-size:auto 100px/);
});
