import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import vm from 'node:vm'
import {buildLifeTimeline} from '../lib/life-timeline.mjs'
const src=readFileSync(new URL('../lib/management-console.js',import.meta.url),'utf8')
const html=readFileSync(new URL('../lib/management-console.html',import.meta.url),'utf8')
const start=src.indexOf('  const createLifePanoramaProjection='),mid=src.indexOf('  const lifePanorama=(()=>',start),end=src.indexOf('  let lifeTimelineFirstRead=',mid)
const NOW=Date.UTC(2026,11,19,13,32),at=m=>NOW-m*60000
const projection=vm.runInNewContext(src.slice(start,mid)+'\ncreateLifePanoramaProjection()')
const clone=x=>JSON.parse(JSON.stringify(x))
test('panorama shares original production surface; no duplicate behavior, emotion, thought or diary components',()=>{
 const panel=html.slice(html.indexOf('<section id="panel-life-agent"'),html.indexOf('<section id="panel-plans"'))
 const pos=id=>panel.indexOf('id="'+id+'"')
 for(const id of ['life-panorama','life-behavior-tree','emotion-current','life-panorama-chart','life-inner-thought-list','life-timeline-list'])assert.equal(panel.match(new RegExp('id="'+id+'"','g'))?.length,1,id)
 assert.ok(pos('life-panorama')<pos('life-behavior-tree')&&pos('life-behavior-tree')<pos('emotion-current')&&pos('emotion-current')<pos('life-panorama-chart')&&pos('life-panorama-chart')<pos('life-timeline-list')&&pos('life-timeline-list')<pos('life-inner-thought-list'))
 assert.match(panel,/<div class="life-ocean-grid" id="life-panorama"/)
 assert.match(panel,/<details id="life-panorama-snapshot-panel" class=/)
 assert.doesNotMatch(panel,/<details[^>]*id="life-panorama-snapshot-panel"[^>]*\bopen\b/)
 assert.match(panel,/data-panorama-span="120" aria-pressed="true"/)
 assert.match(panel,/life-panorama-viewport[^>]+tabindex="0"/)
 assert.match(panel,/id="life-panorama-outside" aria-pressed="false" aria-controls="life-panorama-chart"/)
 assert.ok(pos('life-panorama-outside')<pos('life-panorama-chart'),'range visibility control stays above the chart')
 assert.doesNotMatch(panel,/life-panorama-(?:earlier|later)|生活流时间翻页/)
 assert.ok(panel.includes("左右拖动图表，或聚焦后按 ← / →"))
 assert.match(html,/#life-panorama-chart\{[^}]+touch-action:pan-y pinch-zoom/)
 assert.match(html,/\.pan-thought-link\{opacity:\.22\}/);assert.match(html,/--pan-context-link:#687582/);assert.match(html,/--pan-context-link:#a5b2c2/);assert.match(html,/\.life-panorama-relations \.context\{color:#a5b2c2\}/);assert.match(html,/\.life-panorama-relations \.action\{[^}]+border-top-style:solid/)
 assert.match(html,/\.pan-instant-transition\{[^}]+stroke-dasharray:4 5/)
 assert.match(src,/request\(scope\?'\/emotion-state':'\/emotion-state\?view=current'/)
 assert.match(src,/if\(!Array\.isArray\(data\?\.rows\)\)\{\s*if\(active==='life-agent'\)lifePanorama\.setDiary\(null\)/)
 assert.match(src,/const cards=data\.rows;\s*if\(active==='life-agent'\)lifePanorama\.setDiary\(cards\)/)
 assert.match(src,/lifePanorama\.setThoughts\(rows,data\.instantThought\)/)
 assert.equal(pos('life-instant-thought-panel'),-1,'instant thought is not a separate card')
 assert.ok(pos('life-panorama-chart')<pos('life-panorama-instant-status')&&pos('life-panorama-instant-status')<pos('life-timeline-list'))
 assert.doesNotMatch(src.slice(start,end),/request\(|fetch\(|localStorage|sessionStorage|innerHTML/)
})
test('projection preserves only actual timestamped diary records, original status wording and safe mood fields',()=>{
 const diary=projection.diary([{at:at(2),type:'life-consider',label:'联系主人',title:'主人联系已受理',detail:'未确认送达',extra:'PRIVATE'},{at:at(3),type:'video',dateOnly:true,title:'DATE ONLY'},{at:at(6),type:'emotion',title:'情绪采样'},{at:'invalid',type:'life-rest',title:'INVALID'},{at:at(9),type:'life-rest',title:'自主选择休息'}])
 assert.equal(diary.length,2);assert.equal(diary[1].detail,'未确认送达');assert.doesNotMatch(JSON.stringify(diary),/PRIVATE|DATE ONLY|INVALID/)
 const events=projection.moodHistory([{at:new Date(at(10)).toISOString(),layerState:{status:'current',longTermMood:-12,shortTermValence:37,feelings:[{mood:'curious',intensity:82},{mood:'warm',intensity:51}]},state:{energy:63},preview:{incoming:'SECRET'},summary:'SECRET'},
 {at:new Date(at(5)).toISOString(),source:'owner-reset',state:{energy:40}},
 {at:new Date(at(9)).toISOString(),state:{energy:51}}])
 assert.deepEqual(clone(events[0].feelings),{curious:82,warm:51});assert.equal(events[0].long,-12);assert.equal(events[0].short,37);assert.equal(events[1].long,null);assert.equal(events[2].energy,null);assert.doesNotMatch(JSON.stringify(events),/SECRET/)
 assert.equal(projection.moodCurrent({enabled:false,layers:{status:'current',longTermMood:100}},NOW),null)
})
test('historical thought projection never reconstructs revised or removed content or future choices',()=>{
 const rows=projection.thoughts([{id:'a',text:'当前修订正文',createdAt:at(60),updatedAt:at(20)},{id:'b',text:'第二条',createdAt:at(8),updatedAt:at(8)}])
 assert.deepEqual(clone(projection.thoughtAt(rows,at(40))).map(x=>x.text),[null])
 assert.deepEqual(clone(projection.thoughtAt(rows,at(10))).map(x=>x.text),['当前修订正文'])
 assert.deepEqual(clone(projection.thoughtAt(rows,NOW)).map(x=>x.text),['第二条','当前修订正文'])
 assert.equal(projection.thoughtAt(projection.thoughts([]),NOW).length,0)
 assert.deepEqual(clone(projection.instant({state:'released',text:'private'})),{state:'released'})
 assert.deepEqual(clone(projection.instant({state:'current',at:'invalid',text:'private'})),{state:'unavailable'})
 assert.deepEqual(clone(projection.instant({state:'none',receipt:'format-rejected',text:'private'})),{state:'none',rejected:true})
})
class Element{
 constructor(tag='',id=''){this.tagName=tag;this.id=id;this._text='';this.children=[];this.dataset={};this.attrs={};this.listeners={};this.hidden=false;this.value='';this.style={};this.offsetWidth=260;this.offsetHeight=90}
 set textContent(v){this._text=String(v);this.children=[]}
 get textContent(){return this._text+this.children.map(el=>el.textContent).join('')}
 setAttribute(k,v){this.attrs[k]=String(v);if(k.startsWith('data-'))this.dataset[k.slice(5).replace(/-([a-z])/g,(_,m)=>m.toUpperCase())]=String(v)}
 getAttribute(k){return this.attrs[k]??null}
 removeAttribute(k){delete this.attrs[k]}
 append(...els){for(const el of els){if(el.tagName==='fragment')this.children.push(...el.children);else this.children.push(el)}}
 appendChild(el){this.append(el);return el}
 replaceChildren(...els){this._text='';this.children=[];this.append(...els)}
 addEventListener(k,fn){const old=this.listeners[k];this.listeners[k]=old?(...args)=>{old(...args);fn(...args)}:fn}
 contains(el){return this===el||this.children.some(c=>c.contains(el))}
 querySelectorAll(sel){return this.children.flatMap(c=>[...((sel==='[data-pan-key]'&&c.dataset.panKey||sel==='[data-life-row-key]'&&c.dataset.lifeRowKey||sel.startsWith('.')&&c.className?.split(' ').includes(sel.slice(1))||sel==='button'&&c.tagName==='button')?[c]:[]),...c.querySelectorAll(sel)])}
 querySelector(sel){return this.querySelectorAll(sel)[0]||null}
 closest(sel){return sel==='[data-pan-key]'&&this.dataset.panKey?this:null}
 showModal(){this.open=true} close(){this.open=false;this.listeners.close?.()}
 getBoundingClientRect(){return {width:1040,left:0,right:1040,top:0,bottom:300}}
 focus(){} scrollIntoView(){}
}
test('actual panorama renderer: range, timestamp selection, journal linkage, expiry, evidence failure and clear',async()=>{
 const ids=Object.fromEntries([...html.matchAll(/id="([^"]+)"/g)].map(x=>[x[1],new Element('div',x[1])]))
 assert.equal(ids['life-panorama-journal-scope'],undefined,'retired range/near control is not part of V8')
 const buttons=[30,120,1440].map(n=>{const el=new Element('button');el.dataset.panoramaSpan=String(n);return el})
 const node=(tag,value='',cls='')=>{const el=new Element(tag);el.className=cls;el.textContent=value;return el}
 let filters=0;let message='';let opened=[];let matching=true;let expireHistory,historyConcurrent=0,maxHistoryConcurrent=0;const historyResolvers=new Map(),historyCalls=[],deferred=new Set(['c'.repeat(16)]),historyFixtures=new Map(),failedHistory=new Set()
 let now=NOW,animationFrame=null
 const flushPan=()=>{const fn=animationFrame;animationFrame=null;fn?.()}
 const viewport=new Element('div');ids['life-panorama-chart'].parentElement=viewport;
 class Clock extends Date{static now(){return now}}
 const body=new Element('body');let hovered=null,hitTestAfterRedraw=false
 const ctx={document:{body,querySelector:sel=>body.querySelector(sel),createElementNS:(_,tag)=>new Element(tag),createDocumentFragment:()=>new Element('fragment'),querySelectorAll:()=>buttons,elementFromPoint:()=>hitTestAfterRedraw?ids['life-panorama-chart'].querySelectorAll('[data-pan-key]').find(el=>el.dataset.panKey===hovered?.dataset.panKey):hovered,activeElement:null},$:(id)=>ids[id],Date:Clock,requestAnimationFrame:fn=>{animationFrame=fn;return 1},node,add:(el,...child)=>{el.append(...child);return el},info:v=>node('p',v),window:{innerWidth:400,innerHeight:400,matchMedia:()=>({matches:true})},applyJournalFilter:()=>{filters++},loadPanoramaHistoryThought:ref=>{historyCalls.push(ref);historyConcurrent++;maxHistoryConcurrent=Math.max(maxHistoryConcurrent,historyConcurrent);return (deferred.has(ref)?new Promise(resolve=>historyResolvers.set(ref,resolve)):failedHistory.has(ref)?Promise.reject(Error('fixture failure')):Promise.resolve({thought:historyFixtures.get(ref)||null})).finally(()=>historyConcurrent--)},setTimeout:fn=>{expireHistory=fn;return 1},clearTimeout:()=>{expireHistory=null},message:s=>message=s,galleryForTimelineButton:b=>matching&&b.dataset.galleryId==='a'.repeat(32)?{id:b.dataset.galleryId,images:[{file:'fixture.jpg'}]}:null,openLifeGallery:r=>opened.push(r.id),closeLifeGallery:()=>opened.push('close')}
 let resized
 ctx.ResizeObserver=class{constructor(fn){resized=fn}observe(el){assert.equal(el,viewport)}}
 const ui=vm.runInNewContext(src.slice(start,end)+'\nlifePanorama',ctx)
 const chart=ids['life-panorama-chart'],history=ids['life-panorama-thought-history']
 const journalRows=[{id:'video-a',at:at(10),type:'life-visual',label:'视频观察',title:'精确的观察'},{id:'video-b',at:at(20),type:'life-visual',label:'视频观察',title:'别的观察'},{at:at(60),type:'life-consider',label:'主动交流',title:'主 Session 已受理',detail:'未确认送达'},{at:at(90),type:'life-read',title:'公开资料'},{at:at(45),type:'video',dateOnly:true,title:'不绘制'}];
 ui.setDiary(journalRows);
 ui.setFlow([{steps:['unchanged','recorded','omitted','format-rejected','rejected','private text'].map(code=>({type:'context-evidence',kind:'free-private-feeling',at:at(4),code}))}]);
 const feelingLine=ids['life-panorama-feeling-status']
 assert.match(feelingLine.textContent,/明确无变化 1.*已记录 1.*未回答 1.*格式不符 1.*写入未通过 1/)
 assert.doesNotMatch(feelingLine.textContent,/private text/)
 ui.setFlow([]);assert.equal(feelingLine.hidden,true)
 ui.setMood({enabled:true,layers:{status:'current',longTermMood:10,shortTermValence:32,feelings:[{mood:'curious',intensity:72}]},history:[{at:new Date(at(70)).toISOString(),layerState:{status:'current',longTermMood:-5,shortTermValence:25,feelings:[]},state:{energy:50}}]})
 const retained=[{id:'r',createdAt:at(110),updatedAt:at(30),text:'<img onerror=alert(1)>当前版本'}]
 const instant={state:'current',at:at(4),phase:'experience',receipt:'accepted',text:'<img onerror=alert(2)>真实经历之后的即时念头'}
 ui.setThoughts(retained,instant)
 const tip=body.querySelector('.life-panorama-hover'),find=key=>chart.querySelectorAll('[data-pan-key]').find(el=>el.dataset.panKey===key)
 const hover=(key,x=380,y=380)=>{const hit=find(key);assert.ok(hit,key);hovered=hit;chart.listeners.pointermove({target:{closest:()=>hit},clientX:x,clientY:y});return hit}
 const blur=()=>{hovered=null;chart.listeners.pointerleave()}
 assert.equal(tip.hidden,true);assert.equal(tip.textContent,'')
 assert.match(ids['life-panorama-instant-status'].textContent,/当前有效 · 真实经历之后/)
 assert.doesNotMatch(find('created-r').textContent,/当前版本/);assert.match(find('revised-r').textContent,/当前版本/);assert.match(chart.textContent,/真实经历之后的即时念头/,'live instant thought has a chart caption');assert.equal(ids['life-panorama-action-overview'],undefined,'removed duplicate action overview')
 const allNodes=e=>[e,...e.children.flatMap(allNodes)]
 assert.ok(allNodes(chart).every(e=>e.tagName!=='title'&&!Object.hasOwn(e.attrs,'title')),'no native chart tooltips')
 const instantMarker=hover('instant-current');assert.equal(tip.hidden,false);assert.match(tip.textContent,/<img onerror=alert\(2\)>真实经历之后的即时念头/);assert.match(tip.textContent,/形成于/);assert.equal(instantMarker.attrs['aria-describedby'],tip.id);assert.ok(parseFloat(tip.style.left)+tip.offsetWidth<=392);assert.ok(parseFloat(tip.style.top)+tip.offsetHeight<=392)
 blur();assert.equal(tip.hidden,true);assert.equal(tip.textContent,'');assert.equal(instantMarker.attrs['aria-describedby'],undefined)
 const ref='c'.repeat(16),actionRef='f'.repeat(16),flowKey='flow-'+ref+'-'+actionRef;
 ui.setFlow([{thoughtFlow:{events:[{type:'context-evidence',kind:'instant-thought',code:'accepted',at:at(8),instantRef:ref},{type:'model-choice',at:at(7),action:'observe_video',instantRef:ref,thoughtLink:'instant',actionRef},{type:'action-result',at:at(6),action:'observe_video',result:'verified',actionRef},{type:'execution-result',at:at(5),action:'observe_video',result:'verified',actionRef}]}}]);
 assert.equal(find(flowKey),undefined,'a generic result cannot establish an observation endpoint');
 assert.equal(find('trace-receipt-'+actionRef),undefined);
 ui.setFlow([{thoughtFlow:{events:[{type:'context-evidence',kind:'instant-thought',code:'accepted',at:at(8),instantRef:ref},
  {type:'model-choice',at:at(7),action:'observe_video',instantRef:ref,thoughtLink:'instant',actionRef},
  {type:'action-result',at:at(6),action:'observe_video',result:'visual-read-verified',actionRef}]}}]);
 assert.equal(find('trace-receipt-'+actionRef),undefined,'a verified trace without a matching diary row cannot add a marker');
 assert.equal(find(flowKey),undefined,'the observation cannot link to a nearby different diary item');
 assert.doesNotMatch(ids['life-panorama-snapshot-action'].textContent,/观察视频画面.*来源为决策轨迹/);
 ui.setFlow([{steps:[{type:'context-evidence',kind:'instant-thought',code:'accepted',at:at(8),instantRef:ref},
  {type:'model-choice',at:at(7),action:'observe_video',instantRef:ref,thoughtLink:'instant',actionRef},
  {type:'action-result',at:at(6),action:'observe_video',result:'visual-read-verified',actionRef}]}]);
 ui.setDiary([{id:'actual',at:at(10),type:'life-visual',title:'精确的观察',label:'视频观察',actionRef}]);
 assert.equal(find('trace-receipt-'+actionRef),undefined);
 const historyMarker=find('instant-history-'+ref),link=find(flowKey);assert.ok(historyMarker);assert.equal(link.attrs.visibility,'visible');
 assert.equal(link.children.find(el=>el.attrs.class==='pan-thought-link').attrs['stroke-dasharray'],'none');
 chart.listeners.pointermove({target:{closest:sel=>sel==='[data-pan-key]'?historyMarker:null},clientX:20,clientY:20});assert.equal(link.attrs.visibility,'visible');
 chart.listeners.pointermove({target:{closest:()=>link},clientX:20,clientY:20});assert.equal(link.attrs.visibility,'visible');
 chart.listeners.click({target:{closest:()=>link}});blur();assert.equal(link.attrs.visibility,'visible');assert.equal(link.attrs['data-flow-active'],'false');
 assert.equal(link.attrs['aria-pressed'],undefined);assert.equal(link.attrs.role,'img');
 chart.listeners.click({target:{closest:()=>historyMarker}});assert.match(ids['life-panorama-detail-content'].textContent,/正在读取本机正文/);
 const beforeHistoryY=find('instant-history-'+ref).children[1].attrs.y;
 assert.equal(historyCalls.filter(x=>x===ref).length,1,'chart and modal share a single exact read');
 historyResolvers.get(ref)({thought:{at:at(8)-1,expiresAt:NOW+10000,text:'<strong>本机正文</strong>'}});await new Promise(setImmediate);
 assert.equal(find('instant-history-'+ref).children[1].attrs.y,beforeHistoryY,'exact body arrival does not shift the marker');
 assert.match(find('instant-history-'+ref).textContent,/本机正文/);hover('instant-history-'+ref);assert.match(tip.textContent,/<strong>本机正文<\/strong>/);blur();
 assert.match(ids['life-panorama-detail-content'].textContent,/当前选中/);assert.match(ids['life-panorama-detail-progress'].textContent,/个节点 · 按时间顺序/);
 assert.match(ids['life-panorama-detail-content'].textContent,/<strong>本机正文<\/strong>/);
 expireHistory();assert.match(ids['life-panorama-detail-content'].textContent,/未留存或已到期/);assert.doesNotMatch(chart.textContent,/本机正文<\/strong>/);hover('instant-history-'+ref);assert.match(tip.textContent,/未留存或已到期/);blur();
 const dialog=ids['life-panorama-detail-dialog'];dialog.close();
 const lateRef='1'.repeat(16);deferred.add(lateRef);ui.setFlow([{steps:[{type:'context-evidence',kind:'instant-thought',code:'accepted',at:at(9),instantRef:lateRef}]}]);
 chart.listeners.click({target:{closest:()=>find('instant-history-'+lateRef)}});dialog.close();ui.setThoughts(null);
 historyResolvers.get(lateRef)({thought:{at:at(9),expiresAt:NOW+10000,text:'LATE PRIVATE RESPONSE'}});await new Promise(setImmediate);
 assert.equal(ids['life-panorama-detail-content'].textContent,'');assert.doesNotMatch(chart.textContent,/LATE PRIVATE RESPONSE/);ui.setThoughts(retained,instant);deferred.delete(ref);
 const failedRef='2'.repeat(16);failedHistory.add(failedRef);ui.setFlow([{steps:[{type:'context-evidence',kind:'instant-thought',code:'accepted',at:at(9),instantRef:failedRef}]}]);await new Promise(setImmediate);
 hover('instant-history-'+failedRef);assert.match(tip.textContent,/本机正文暂不可读/);blur();
 const clearRef='7'.repeat(16);historyFixtures.set(clearRef,{at:at(9),expiresAt:NOW+10000,text:'清理失效检查正文'});ui.setFlow([{steps:[{type:'context-evidence',kind:'instant-thought',code:'accepted',at:at(9),instantRef:clearRef}]}]);await new Promise(setImmediate);assert.match(chart.textContent,/清理失效检查正文/);
 ui.setThoughts(retained,{state:'released',restartClearPending:true});assert.doesNotMatch(chart.textContent,/清理失效检查正文/);hover('instant-history-'+clearRef);assert.match(tip.textContent,/本机正文暂不可读/);blur();ui.setThoughts(retained,instant);
 // Offscreen reads survive a pan, not a source removal or an unreadable turn.
 const panRef='8'.repeat(16),sample={steps:[{type:'context-evidence',kind:'instant-thought',code:'accepted',at:at(10),instantRef:panRef}]};
 const panBody={at:at(10),expiresAt:NOW+10000,text:'往返保留的正文'};
 deferred.add(panRef);ui.setFlow([sample]);ui.jump(at(360));
 assert.equal(find('instant-history-'+panRef),undefined);
 ids['life-panorama-now'].listeners.click();
 assert.equal(historyCalls.filter(x=>x===panRef).length,1);
 ui.jump(at(360));historyResolvers.get(panRef)({thought:panBody});await new Promise(setImmediate);
 assert.doesNotMatch(chart.textContent,/往返保留/);
 ids['life-panorama-now'].listeners.click();assert.match(chart.textContent,/往返保留/);
 ui.jump(at(360));ui.setFlow([sample]);ids['life-panorama-now'].listeners.click();
 assert.equal(historyCalls.filter(x=>x===panRef).length,1);
 ui.jump(at(360));ui.setFlow([]);ui.setFlow([sample]);ids['life-panorama-now'].listeners.click();
 assert.equal(historyCalls.filter(x=>x===panRef).length,2);
 assert.doesNotMatch(chart.textContent,/往返保留/);
 ui.setThoughts(null);historyResolvers.get(panRef)({thought:panBody});await new Promise(setImmediate);
 assert.doesNotMatch(chart.textContent,/往返保留/);
 ui.setFlow([]);ui.setThoughts(retained,instant);
 // Cross six non-overlapping windows. The newest stays warm, the oldest
 // must be evicted. Live timers still clear the cache independently.
 const batches=Array.from({length:6},(_,i)=>Array.from({length:10},(_,j)=>{
   const key=(1024+i*10+j).toString(16).padStart(16,'0'),when=at(180*(i+1)+j);
   historyFixtures.set(key,{at:when,expiresAt:NOW+100000,text:'样本'+i+'-'+j});
   return {type:'context-evidence',kind:'instant-thought',code:'accepted',instantRef:key,at:when};
 }));
 ui.setFlow([{steps:batches.flat()}]);
 const visit=async i=>{ui.jump(at(180*(i+1)));await new Promise(setImmediate)};
 const beforeWindows=historyCalls.length;
 for(let i=0;i<6;i++)await visit(i);
 assert.equal(historyCalls.length-beforeWindows,60);
 await visit(4);assert.equal(historyCalls.length-beforeWindows,60);
 await visit(0);assert.ok(historyCalls.length-beforeWindows>60);
 const beforeChange=historyCalls.length;
 batches[0][0].at+=1;ui.setFlow([{steps:batches.flat()}]);await new Promise(setImmediate);
 assert.equal(historyCalls.length,beforeChange+1,'same id with a changed origin needs another read');
 ui.setFlow([]);ids['life-panorama-now'].listeners.click();
 const closelyRelated='9'.repeat(16);
 const thoughtMarker=(instantRef,at,previousInstantRef)=>({type:'context-evidence',kind:'instant-thought',code:'accepted',instantRef,at,previousInstantRef,semanticInstantRef:previousInstantRef});
 ui.setFlow([{steps:[thoughtMarker(ref,at(8)),thoughtMarker(closelyRelated,at(8)+1200,ref)]}]);
 const arcs=allNodes(chart).filter(el=>el.attrs.class==='pan-instant-transition');
 assert.equal(arcs.length,1);
 assert.equal(arcs[0].attrs['pointer-events'],'none');
 const markerShape=id=>find('instant-history-'+id).children.at(-1).attrs.y;
 assert.notEqual(markerShape(ref),markerShape(closelyRelated),'closely timed thoughts retain separate click targets');
 buttons[0].listeners.click();
 assert.equal(allNodes(chart).filter(el=>el.attrs.class==='pan-instant-transition').length,1);
 buttons[1].listeners.click();
 ui.setFlow([{steps:[{type:'model-choice',at:at(7),action:'observe_video',thoughtLink:'retained',retainedRef:'e'.repeat(16),actionRef},
   {type:'action-result',at:at(5),action:'observe_video',result:'verified',actionRef}]}]);
 assert.equal(chart.querySelectorAll('[data-pan-key]').filter(el=>el.dataset.panKey.startsWith('retained-history-')).length,0);
 assert.equal(find(flowKey),undefined);ui.setFlow([]);

 const retainedRef='d'.repeat(16),releasedRef='e'.repeat(16);
 ui.setThoughts([{...retained[0],ref:retainedRef}],{...instant,restartSaved:true});
 ui.setFlow([{thoughtFlow:{events:[
 {type:'context-evidence',kind:'retained-thought-lifecycle',code:'retained',retainedRef,at:at(110)},
 {type:'context-evidence',kind:'instant-thought',code:'accepted',instantRef:ref,at:at(35)},
 {type:'context-evidence',kind:'retained-thought-lifecycle',code:'revised',retainedRef,at:at(30),instantRef:ref},
 {type:'model-choice',action:'observe_video',thoughtLink:'retained',retainedRef,at:at(9),actionRef},
 {type:'action-result',action:'observe_video',result:'verified',at:at(8),actionRef},
 {type:'context-evidence',kind:'retained-thought-lifecycle',code:'released',retainedRef:releasedRef,at:at(6),text:'FORGOTTEN'}]}}]);
 assert.match(ids['life-panorama-instant-status'].textContent,/已保存重启检查点/);
 hover('revised-r');const retainedLink=find('flow-'+retainedRef+'-'+actionRef);assert.ok(retainedLink);assert.equal(retainedLink.attrs.visibility,'visible');
 chart.listeners.click({target:{closest:()=>find('revised-r')}});assert.match(ids['life-panorama-detail-content'].textContent,/精确的观察/);assert.match(ids['life-panorama-detail-content'].textContent,/从即时想法修订自主想法/);assert.equal(allNodes(chart).filter(el=>el.attrs.class==='pan-instant-transition').length,1);ids['life-panorama-detail-dialog'].close();
 const released=find('retained-history-'+releasedRef+'-'+at(6)+'-released');assert.ok(released);chart.listeners.click({target:{closest:()=>released}});assert.match(ids['life-panorama-detail-content'].textContent,/正文不还原/);assert.doesNotMatch(ids['life-panorama-detail-content'].textContent,/FORGOTTEN/);ids['life-panorama-detail-dialog'].close();

 // Actual production DOM: intermediate retained revision, separate
 // branches, explicit incoming/outgoing focus, and exact diary endpoints.
 const [root,childA,childB,unrelated,actualRef,contextRef,missingRef]=['1','2','3','4','5','6','7'].map(x=>x.repeat(16));
 const t0=at(25),t1=t0+1000,t2=t0+2000;
 const lifecycle=(code,when,instantRef)=>({type:'context-evidence',kind:'retained-thought-lifecycle',code,at:when,retainedRef,...(instantRef?{instantRef}:{})});
 const accepted=(instantRef,when,extra={})=>({type:'context-evidence',kind:'instant-thought',code:'accepted',instantRef,at:when,...extra});
 const choose=(instantRef,actionRef,when,extra={})=>[
   {type:'model-choice',action:'observe_video',instantRef,actionRef,at:when,...extra},
   {type:'action-result',action:'observe_video',actionRef,result:'visual-read-verified',at:when+500}
 ];
 ui.setThoughts([{...retained[0],ref:retainedRef,updatedAt:at(19)}],instant);
 const fixture=[
   lifecycle('retained',at(110)),accepted(root,at(40)),lifecycle('revised',at(35),root),
   accepted(childA,t0,{semanticRetainedRef:retainedRef}),
   accepted(childB,t1,{previousInstantRef:childA,semanticInstantRef:childA}),
   accepted(unrelated,t2,{previousInstantRef:childB,semanticEarlierRef:childA}),
   ...choose(childA,actualRef,at(22),{thoughtLink:'retained',retainedRef}),
   lifecycle('revised',at(19)),...choose(childB,contextRef,at(18)),
   ...choose(childB,missingRef,at(17),{thoughtLink:'instant'})
 ];
 ui.setDiary([
   {id:'exact',at:at(22)+500,type:'life-visual',title:'准确执行',actionRef:actualRef},
   {id:'context',at:at(18)+500,type:'life-visual',title:'曾提供上下文',actionRef:contextRef},
   {id:'nearby',at:at(17)+500,type:'life-visual',title:'不能凭时间补线'}
 ]);
 ui.setFlow([{steps:fixture}]);
 const intermediate=find('retained-history-'+retainedRef+'-'+at(35)+'-revised');
 assert.ok(intermediate,'an intermediate committed revision is a visible real endpoint');
 assert.ok(find('revised-r'),'latest revision remains a real event node');
 const retainedOrigin=find('retained-origin-'+retainedRef+'-'+at(35)+'-revised');
 const retainedSource=find('retained-source-'+retainedRef+'-'+childA);
 const priorChoice=find('flow-'+retainedRef+'-'+actualRef),contextLink=find('flow-'+childB+'-'+contextRef);
 const branchA=find('transition-'+childA+'-'+childB),branchB=find('transition-'+childA+'-'+unrelated);
 const visiblePath=g=>g.children[1],pathStart=g=>visiblePath(g).attrs.d.split(' ').slice(1,3).map(Number),pathEnd=g=>visiblePath(g).attrs.d.split(' ').slice(-2).map(Number);
 const revisionX=Number(intermediate.children.at(-1).attrs.x)+4;
 assert.equal(pathEnd(retainedOrigin)[0],revisionX,'reverse provenance ends at the exact intermediate revision');
 assert.equal(pathStart(retainedSource)[0],revisionX,'long-to-instant sources its latest known version at the time');
 assert.equal(pathStart(priorChoice)[0],revisionX,'execution link anchors to version offered at choice, not later revision');
 assert.ok(visiblePath(retainedOrigin).attrs['marker-end'].includes('retained'));
 assert.ok(visiblePath(branchA).attrs['marker-end'].includes('instant'));
 assert.notEqual(visiblePath(branchA).attrs.d,visiblePath(branchB).attrs.d,'nearby branches use different curves');
 assert.equal(visiblePath(contextLink).attrs['stroke-dasharray'],'1 6');
 assert.equal(visiblePath(contextLink).attrs.stroke,'var(--pan-context-link)');assert.equal(visiblePath(priorChoice).attrs.stroke,'var(--pan-action-link)');assert.equal(visiblePath(priorChoice).attrs['stroke-dasharray'],'none');assert.equal(visiblePath(priorChoice).attrs['stroke-width'],'1.1');
 assert.equal(contextLink.attrs.visibility,'hidden');
 assert.equal(find('flow-'+childB+'-'+missingRef),undefined,'never invent a relationship from an adjacent diary time');
 const layer=chart.children.find(el=>el.attrs['data-relation-layer']==='true');
 assert.ok(layer.contains(priorChoice));
 assert.ok(chart.children.indexOf(layer)<chart.children.indexOf(intermediate),'relationship hit areas render behind every thought marker');
 assert.equal(priorChoice.children[0].attrs.d,visiblePath(priorChoice).attrs.d,'visible geometry and hit geometry agree');
 assert.equal(priorChoice.children[0].attrs['pointer-events'],'stroke');
 hover('instant-history-'+childB);
 assert.equal(branchA.attrs['data-flow-active'],'true','incoming edge is highlighted from destination');
 assert.equal(branchB.attrs['data-flow-muted'],'true','different sibling is subdued');
 assert.equal(contextLink.attrs.visibility,'visible');
 blur();
 // Action endpoint focus exposes even context-only edges (not a causal statement).
 const contextAction=chart.querySelectorAll('[data-pan-key]').find(el=>el.dataset.panKey.startsWith('action-')&&el.attrs['aria-label'].includes('曾提供上下文'));
 chart.listeners.focusin({target:{closest:()=>contextAction}});
 assert.equal(contextLink.attrs['data-flow-active'],'true');
 assert.equal(contextLink.attrs.visibility,'visible');
 chart.listeners.focusout();assert.equal(contextLink.attrs.visibility,'hidden');
 // Optional all-auxiliary-edges switch is reachable without hover, including on touch devices.
 ids['life-panorama-context'].listeners.click();assert.equal(contextLink.attrs.visibility,'visible');
 assert.equal(ids['life-panorama-context'].attrs['aria-pressed'],'true');
 ids['life-panorama-context'].listeners.click();assert.equal(contextLink.attrs.visibility,'hidden');
 chart.listeners.click({target:{closest:()=>branchA}});blur();
 assert.equal(branchA.attrs['aria-pressed'],undefined);assert.equal(branchA.attrs['data-flow-active'],'false');assert.equal(branchB.attrs['data-flow-active'],'false');
 chart.listeners.keydown({key:'Enter',target:{closest:()=>branchA},preventDefault(){}});assert.equal(branchA.attrs['data-flow-active'],'false');
 const originalBounds=chart.getBoundingClientRect;chart.getBoundingClientRect=()=>({...originalBounds(),width:390});
 const resize=width=>resized([{contentRect:{width}}])
 resize(400);const pendingResize=animationFrame
 assert.equal(typeof pendingResize,'function')
 resize(390);assert.equal(animationFrame,pendingResize);flushPan()
 resize(390);assert.equal(animationFrame,null,'height-only resize does not draw again')
 resize(0);assert.equal(animationFrame,null,'hidden chart stays idle')
 const narrow=find('transition-'+childA+'-'+childB),narrowPath=visiblePath(narrow).attrs.d;
 const xs=narrowPath.match(/-?\d+(?:\.\d+)?/g).filter((_,i)=>i%2===0).map(Number);
 assert.ok(xs.every(x=>x>=126&&x<=368),'narrow chart curves stay within the plot');
 chart.getBoundingClientRect=originalBounds;ui.render();
 // Four exact receipts with the same timestamp share only three action lanes;
 // every receipt remains represented and duplicated geometry is fanned.
 const sharedRefs=['8','9','a','b'].map(x=>x.repeat(16)),sharedAt=at(15);
 ui.setDiary(sharedRefs.map((actionRef,i)=>({id:'shared-'+i,at:sharedAt+500,type:'life-visual',title:'密集真实记录 '+i,actionRef})));
 ui.setFlow([{steps:[...fixture,...sharedRefs.flatMap(actionRef=>choose(childB,actionRef,sharedAt,{thoughtLink:'instant'}))]}]);
 const sharedPaths=sharedRefs.map(actionRef=>visiblePath(find('flow-'+childB+'-'+actionRef)).attrs.d);
 assert.equal(new Set(sharedPaths).size,sharedRefs.length,'same grouped glyphs still have distinct exact relationship strokes');
 // Duplicate exact rows are still ambiguous: no edge even with the aid switched on.
 ui.setDiary([{id:'one',at:at(18),type:'life-visual',title:'同一引用',actionRef:contextRef},
   {id:'two',at:at(18)+1,type:'life-visual',title:'重复引用',actionRef:contextRef}]);
 assert.equal(find('flow-'+childB+'-'+contextRef),undefined);
 ui.setFlow([]);ui.setDiary([{id:'video-a',at:at(10),type:'life-visual',label:'视频观察',title:'精确的观察'},{id:'video-b',at:at(20),type:'life-visual',label:'视频观察',title:'别的观察'},{at:at(60),type:'life-consider',label:'主动交流',title:'主 Session 已受理',detail:'未确认送达'},{at:at(90),type:'life-read',title:'公开资料'},{at:at(45),type:'video',dateOnly:true,title:'不绘制'}]);ui.setThoughts(retained,instant);ids['life-panorama-now'].listeners.click();
 hover('created-r');assert.match(tip.textContent,/修订前正文未保留/);assert.doesNotMatch(tip.textContent,/当前版本/)
 hover('revised-r');assert.match(tip.textContent,/当前版本/)
 const currentVersion=find('revised-r');assert.ok(currentVersion.children.some(e=>e.tagName==='rect'&&e.attrs['pointer-events']==='all'));assert.equal(find('retained-r'),undefined,'no persistent version segment');assert.ok(!currentVersion.children.some(e=>e.tagName==='line'),'revision is a point, not a line')
 blur();const keyboardTarget=find('instant-current');chart.listeners.focusin({target:{closest:()=>keyboardTarget}});assert.match(tip.textContent,/即时念头/)
 chart.listeners.keydown({key:'Escape'});assert.equal(tip.hidden,true);assert.equal(tip.textContent,'')
 assert.match(chart.textContent,/行为/);assert.doesNotMatch(chart.textContent,/不绘制/);assert.match(ids['life-panorama-status'].textContent,/已读取/)
 assert.equal(history.hidden,true)
 const modal=ids['life-panorama-detail-dialog'],content=ids['life-panorama-detail-content']
 const videoCard=new Element('article');videoCard.dataset.lifeRowKey='video-a';const videoButton=new Element('button');videoButton.className='life-timeline-gallery-open';videoButton.dataset.galleryId='a'.repeat(32);videoButton.dataset.replayState='ready';videoButton.disabled=false;videoCard.append(videoButton);ids['life-timeline-list'].append(videoCard)
 const secondCard=new Element('article');secondCard.dataset.lifeRowKey='video-b';const secondButton=new Element('button');secondButton.className='life-timeline-gallery-open';secondButton.disabled=true;secondButton.dataset.replayState='expired';secondButton.textContent='已超过保留期';secondCard.append(secondButton);ids['life-timeline-list'].append(secondCard)
 const note='演示者用螺丝刀拆开录音机外壳。';
 const selectionRef='a'.repeat(16),metadataRef='b'.repeat(16),bvid='BV1234567890';
 const storyFlow=[{steps:[thoughtMarker(ref,at(14)),
  {type:'model-choice',action:'inspect_exploration',actionRef:metadataRef,instantRef:ref,thoughtLink:'instant',at:at(13)},
  {type:'action-result',action:'inspect_exploration',actionRef:metadataRef,result:'verified-metadata',at:at(12)},
  {type:'model-choice',action:'observe_video',actionRef,instantRef:ref,thoughtLink:'instant',at:at(11)},
  {type:'context-evidence',kind:'video-selection',code:'selection-recorded',action:'observe_video',actionRef,selectionRef,at:at(11)},
  {type:'action-result',action:'observe_video',actionRef,result:'visual-read-verified',at:at(10)}]}];
 ui.setFlow(storyFlow);
 const authoritatives=[...journalRows.map(row=>row.id==='video-a'?{...row,actionRef,bvid,title:'录音机拆解',sceneNotes:[note],detail:'只用于手账的采样计数'}:row),
  {id:'picked-video',label:'入选视频',type:'video',at:at(11),bvid,title:'录音机拆解',selectionRef},
  {id:'verified-metadata',label:'核验视频资料',type:'life-read',at:at(12),bvid,title:'录音机拆解',actionRef:metadataRef,storySummary:'核对了视频的公开资料。'}];
 ui.setDiary(authoritatives);
 assert.ok(find(flowKey));
 assert.ok(find('flow-'+ref+'-selection-'+selectionRef));
 assert.ok(find('flow-'+ref+'-'+metadataRef));
 const clickStory=()=>chart.listeners.click({target:{closest:()=>find('instant-history-'+ref)}});
 clickStory();
 assert.match(content.textContent,/核验视频资料.*核对了视频的公开资料.*入选视频.*采样画面描述.*螺丝刀拆开录音机外壳/);
 assert.equal(allNodes(content).filter(el=>el.tagName==='a'&&el.href==='https://www.bilibili.com/video/'+bvid).length,3);
 assert.doesNotMatch(content.textContent,/只用于手账的采样计数|来源为决策轨迹/);
 assert.equal(allNodes(content).find(el=>el.tagName==='a')?.href,'https://www.bilibili.com/video/BV1234567890');
 content.querySelector('.life-panorama-detail-gallery').listeners.click();
 assert.deepEqual(opened,['a'.repeat(32)]);assert.equal(modal.open,false);
 opened=[];ui.setDiary(journalRows);clickStory();
 assert.doesNotMatch(content.textContent,/录音机拆解|螺丝刀|别的观察|来源为决策轨迹|这条记录未关联到具体视频/);
 assert.equal(find(flowKey),undefined);
 assert.equal(find('flow-'+ref+'-selection-'+selectionRef),undefined);
 assert.equal(find('flow-'+ref+'-'+metadataRef),undefined);
 assert.equal(content.querySelector('.life-panorama-detail-gallery'),null);
 modal.close();ui.setFlow([]);
 const clickAt=at=>{const n=chart.querySelectorAll('[data-pan-key]').find(el=>el.dataset.panKey.startsWith('action-'+at+'-'));assert.ok(n);chart.listeners.click({target:{closest:()=>n}})}
 clickAt(at(10));assert.equal(modal.open,true);assert.equal(opened.length,0);content.querySelector('.life-panorama-detail-gallery').listeners.click();assert.deepEqual(opened,['a'.repeat(32)]);assert.notEqual(modal.open,true)
 clickAt(at(20));assert.equal(modal.open,true);assert.match(content.textContent,/别的观察/);assert.match(content.textContent,/已超过保留期/);assert.equal(opened.length,1);
 ui.setDiary([...journalRows,{id:'unrelated',at:at(9),type:'life-read',title:'下一次同步的无关记录'}]);
 assert.equal(modal.open,true,'an unrelated diary update preserves the open detail');
 ui.setDiary(journalRows.filter(row=>row.id!=='video-b'));
 assert.equal(modal.open,false,'removing the actual opened row clears it');
 ui.setDiary(journalRows);
 const nativeClose=modal.close;
 modal.close=function(){this.open=false;};
 clickAt(at(20));ids['life-panorama-detail-close'].listeners.click();clickAt(at(10));
 modal.listeners.close();assert.equal(modal.open,true);assert.match(content.textContent,/精确的观察/);
 modal.close=nativeClose;modal.close();
 matching=false;clickAt(at(10));assert.equal(modal.open,true);assert.match(content.textContent,/精确的观察/);const unavailable=content.querySelector('.life-panorama-detail-gallery');unavailable.listeners.click();assert.equal(unavailable.disabled,true);assert.equal(opened.length,1);modal.close();matching=true
 videoButton.dataset.replayState='pending';videoButton.disabled=true;videoButton.textContent='正在核对画面';
 clickAt(at(10));
 let detailGallery=content.querySelector('.life-panorama-detail-gallery');
 assert.equal(detailGallery.disabled,true);
 videoButton.dataset.replayState='error';videoButton.disabled=false;videoButton.textContent='回放加载失败 · 重试';
 ui.refreshDetailGallery();
 assert.equal(detailGallery.disabled,false);assert.match(detailGallery.textContent,/重试/);
 let resolveGallery;
 ctx.loadLifeVideoGallery=()=>new Promise(resolve=>{resolveGallery=resolve});
 const beforeRetry=opened.length,retry=detailGallery.listeners.click();
 assert.equal(detailGallery.disabled,true);
 videoButton.dataset.replayState='ready';resolveGallery();await retry;
 assert.equal(opened.length,beforeRetry+1);assert.equal(modal.open,false);
 videoButton.dataset.replayState='error';
 clickAt(at(10));detailGallery=content.querySelector('.life-panorama-detail-gallery');
 const lateGallery=detailGallery.listeners.click();
 modal.close();clickAt(at(20));
 videoButton.dataset.replayState='ready';resolveGallery();await lateGallery;
 assert.equal(opened.length,beforeRetry+1);assert.match(content.textContent,/别的观察/);modal.close();
 const target=chart.querySelectorAll('[data-pan-key]').find(el=>el.dataset.panKey.startsWith('action-'+at(60)+'-'))
 assert.ok(target);assert.equal(target.attrs['pointer-events'],'bounding-box')
 const hit=target.children.find(el=>el.tagName==='rect'&&el.attrs.fill==='transparent');assert.ok(hit);assert.equal(hit.attrs['pointer-events'],'all')
 chart.listeners.click({target:{closest:()=>target}});assert.equal(ui.isSelected(at(60)),true);assert.match(ids['life-panorama-snapshot-action'].textContent,/主 Session 已受理/);assert.equal(modal.open,true);assert.match(content.textContent,/未确认送达/);modal.close()
 const revised=find('revised-r');chart.listeners.click({target:{closest:()=>revised}});assert.match(content.textContent,/当前版本/);modal.close();const created=find('created-r');chart.listeners.click({target:{closest:()=>created}});assert.match(content.textContent,/修订前正文未保留/);assert.doesNotMatch(content.textContent,/当前版本/);modal.close()
 ui.jump(at(60));assert.equal(ui.isSelected(at(60)),true);assert.equal(history.hidden,false);assert.equal(ids['life-inner-thought-list'].hidden,true);assert.match(history.textContent,/修订前正文未保留/);assert.doesNotMatch(history.textContent,/当前版本/)
 assert.match(ids['life-panorama-snapshot-action'].textContent,/未确认送达/);assert.match(ids['life-panorama-snapshot-mood'].textContent,/长期心境 -5/);assert.equal(ui.journalVisible(at(90)),true,'journal keeps full selected time range, not the retired near-only filter')
 ui.jump(at(20));assert.match(history.textContent,/<img onerror=alert\(1\)>当前版本/);assert.match(ids['life-panorama-snapshot-mood'].textContent,/最近样本/)
 const localDay=new Date(NOW).toLocaleDateString('sv-SE');
 buttons[2].listeners.click();assert.equal(ui.journalVisible(NaN,localDay),true,'date-only records remain available in the day view');
 assert.equal(ui.journalVisible(NaN,'2026-01-01'),false);assert.equal(ui.journalVisible(NaN,'broken'),false);
 buttons[0].listeners.click();assert.equal(ids['life-panorama-cursor'].max,'30');assert.equal(ui.journalVisible(at(90)),false);
 assert.equal(ui.journalVisible(NaN,localDay),false,'a record with no time cannot be placed in a 30-minute window');
 ids['life-panorama-now'].listeners.click();
 const oldThought='3'.repeat(16),newThought='4'.repeat(16),oldAction='5'.repeat(16);
 historyFixtures.set(oldThought,{at:at(400),expiresAt:NOW+10000,text:'跨范围原始想法正文'});
 const oldRow={id:'old-action',at:at(380),type:'life-read',title:'超过当前窗口的原始手账',actionRef:oldAction};
 const oldCard=new Element('article'),oldButton=new Element('button');let journalFocused=false;
 oldCard.dataset.lifeRowKey=oldRow.id;oldButton.focus=()=>{journalFocused=true};oldCard.append(oldButton);ids['life-timeline-list'].append(oldCard);
 ui.setDiary([...journalRows,oldRow]);
 ui.setFlow([{steps:[thoughtMarker(oldThought,at(400)),{type:'model-choice',at:at(390),action:'observe_video',instantRef:oldThought,actionRef:oldAction,thoughtLink:'instant'},
  {type:'action-result',at:at(380),action:'observe_video',actionRef:oldAction,result:'visual-read-verified'},thoughtMarker(newThought,at(5),oldThought)]}]);
 const newMarker=find('instant-history-'+newThought);
 assert.ok(newMarker);
 const outside=ids['life-panorama-outside'];
 assert.equal(find('instant-history-'+oldThought),undefined,'historical neighbor is not mounted by default');
 assert.equal(find('transition-'+oldThought+'-'+newThought),undefined);
 assert.equal(find('flow-'+oldThought+'-'+oldAction),undefined);
 assert.ok(!chart.querySelectorAll('[data-pan-key]').some(e=>e.attrs['data-pan-boundary']));
 assert.ok(!historyCalls.includes(oldThought),'default view does not read external thought bodies');
 ids['life-panorama-context'].listeners.click();
 assert.equal(find('transition-'+oldThought+'-'+newThought),undefined,'context control does not override time scope');
 ids['life-panorama-context'].listeners.click();
 // The original story still reaches exact history without showing every branch.
 chart.listeners.click({target:{closest:()=>newMarker}});
 assert.match(ids['life-panorama-detail-content'].textContent,/超过当前窗口的原始手账/);
 ids['life-panorama-detail-dialog'].close();
 outside.listeners.click();assert.equal(outside.attrs['aria-pressed'],'true');
 const priorMarker=find('instant-history-'+oldThought);
 assert.equal(priorMarker?.attrs['data-pan-boundary'],'before','preloaded prior thought remains an actual boundary endpoint');
 await new Promise(setImmediate);hover('instant-history-'+oldThought);assert.match(tip.textContent,/跨范围原始想法正文/);blur();assert.match(find('instant-history-'+oldThought).textContent,/跨范围原始想法正文/);
 const narrowBounds=chart.getBoundingClientRect;chart.getBoundingClientRect=()=>({...narrowBounds.call(chart),width:320,right:320});ui.render();hover('instant-history-'+oldThought);assert.match(tip.textContent,/跨范围原始想法正文/);blur();
 for(const n of chart.querySelectorAll('[data-pan-key]').filter(e=>e.dataset.panKey.startsWith('instant-history-'))){const hit=n.children[0];assert.ok(Number(hit.attrs.x)>=126&&Number(hit.attrs.x)+Number(hit.attrs.width)<=298);}
 chart.getBoundingClientRect=narrowBounds;ui.render();
 assert.equal(find('transition-'+oldThought+'-'+newThought)?.attrs.visibility,'visible');
 const priorAction=chart.querySelectorAll('[data-pan-key]').find(e=>e.dataset.panKey.startsWith('action-'+oldRow.at+'-'));
 assert.equal(priorAction?.attrs['data-pan-boundary'],'before');
 assert.equal(find('flow-'+oldThought+'-'+oldAction)?.attrs.visibility,'visible','preloaded unique prior diary row retains exact receipt link');
 assert.match(priorAction.attrs['aria-label'],/范围前.*超过当前窗口的原始手账/);
 assert.ok(chart.querySelectorAll('[data-pan-key]').some(e=>e.attrs['aria-label']?.includes('精确的观察')));
 // Invalidating exact endpoints cannot be replaced by adjacent rows.
 ui.setDiary([...journalRows,oldRow,{...oldRow,id:'ambiguous'}]);
 assert.equal(find('flow-'+oldThought+'-'+oldAction),undefined);
 assert.ok(!chart.querySelectorAll('[data-pan-key]').some(e=>e.attrs['aria-label']?.includes('超过当前窗口的原始手账')));
 ui.setDiary([...journalRows,oldRow]);
 const priorButton=chart.querySelectorAll('[data-pan-key]').find(e=>e.dataset.panKey.startsWith('action-'+oldRow.at+'-'));
 assert.ok(priorButton);chart.listeners.click({target:{closest:()=>priorButton}});assert.equal(ui.isSelected(oldRow.at),true);
 assert.match(ids['life-panorama-detail-content'].textContent,/超过当前窗口的原始手账/);
 ids['life-panorama-detail-dialog'].close();ids['life-panorama-now'].listeners.click();
 chart.listeners.click({target:{closest:()=>find('instant-history-'+newThought)}});
 content.querySelector('.life-panorama-detail-journal').listeners.click();
 assert.equal(ids['life-panorama-cursor'].max,'30');assert.equal(ui.isSelected(oldRow.at),true);assert.equal(journalFocused,true);
 assert.equal(modal.open,false);
 outside.listeners.click();assert.equal(outside.attrs['aria-pressed'],'false');
 ids['life-panorama-now'].listeners.click();
 assert.equal(find('instant-history-'+oldThought),undefined);
 // Long-term tracks stay visible, but a week-old version must not pull in
 // its historical action fan or connect the clipped left edge to current events.
 buttons[1].listeners.click();
 const weekRef='d'.repeat(16),weekInstant='8'.repeat(16),weekAction='9'.repeat(16),weekRecentAction='a'.repeat(16);
 const oldAt=at(7*24*60-10);
 ui.setThoughts([{id:'week',ref:weekRef,createdAt:oldAt,updatedAt:oldAt,text:'长期想法仍有效'}],instant);
 const oldChoice={id:'week-action',at:oldAt+3000,type:'life-visual',title:'一周前的行为',actionRef:weekAction};
 const oldFan=Array.from({length:12},(_,i)=>({id:'week-fan-'+i,at:oldAt+10000+i*1000,type:'life-visual',title:'历史行为 '+i,actionRef:(100+i).toString(16).padStart(16,'0')}));
 const oldReleasedRef='f'.repeat(16),freshRef='b'.repeat(16),freshChoice={id:'fresh-action',at:at(2)+500,type:'life-visual',title:'当天即时关联',actionRef:freshRef};
 const recentChoice={id:'new-action',at:at(3)+500,type:'life-visual',title:'今天的行为',actionRef:weekRecentAction};
 ui.setDiary([oldChoice,...oldFan,recentChoice,freshChoice]);
 ui.setFlow([{steps:[lifecycle('retained',oldAt),accepted(oldReleasedRef,oldAt+500),accepted(weekInstant,at(7),{semanticRetainedRef:weekRef}),
   {type:'context-evidence',kind:'instant-thought',code:'released',instantRef:oldReleasedRef,at:at(5)},
   ...choose(weekInstant,weekAction,oldAt+2500,{thoughtLink:'retained',retainedRef:weekRef}),
   ...oldFan.flatMap(row=>choose(weekInstant,row.actionRef,row.at-500,{thoughtLink:'retained',retainedRef:weekRef})),
   ...choose(weekInstant,weekRecentAction,at(3),{thoughtLink:'retained',retainedRef:weekRef}),
   ...choose(weekInstant,freshRef,at(2),{thoughtLink:'instant'})]}]);
 assert.equal(find('retained-week'),undefined,'still-retained old thought does not occupy a track');
 assert.equal(find('created-week'),undefined,'creation is genuinely outside the current window');
 const oldUse=find('retained-use-'+weekRef+'-'+at(7)+'-referenced');
 assert.ok(oldUse,'actual recent reference is a local event, not a seven-day line');
 assert.ok(find('instant-history-'+weekInstant));
 assert.equal(find('instant-history-'+oldReleasedRef),undefined);
 assert.ok(find('instant-release-'+oldReleasedRef),'a real in-window release survives cropping its original thought');
 assert.match(chart.textContent,/今天的行为/);
 assert.doesNotMatch(chart.textContent,/一周前的行为|历史行为/);
 assert.ok(find('flow-'+weekInstant+'-'+freshRef),'fresh exact action remains visible');
 const cleanHeight=chart.attrs.viewBox;
 assert.equal(chart.querySelectorAll('[data-pan-key]').filter(e=>e.dataset.panKey.startsWith('flow-')&&e.attrs.visibility==='visible').length,2,'only the two in-window actions are linked');
 assert.ok(find('retained-source-'+weekRef+'-'+weekInstant));
 assert.ok(find('flow-'+weekRef+'-'+weekRecentAction));
 hover('retained-use-'+weekRef+'-'+at(7)+'-referenced');assert.match(tip.textContent,/长期想法仍有效/);assert.ok(find('flow-'+weekRef+'-'+weekRecentAction));blur();
 chart.listeners.click({target:{closest:()=>oldUse}});assert.match(content.textContent,/长期想法仍有效/);assert.match(content.textContent,/今天的行为/);modal.close();
 outside.listeners.click();
 assert.ok(find('retained-use-'+weekRef+'-'+at(7)+'-referenced'),'the in-window use stays mounted with its original timestamp');
 assert.ok(find('retained-version-'+weekRef+'-'+at(7)+'-referenced'),'exact boundary version connects to the local use');
 assert.ok(find('retained-source-'+weekRef+'-'+weekInstant));
 assert.ok(find('flow-'+weekRef+'-'+weekRecentAction));
 assert.ok(chart.querySelectorAll('[data-pan-key]').some(e=>e.attrs['aria-label']?.includes('一周前的行为')&&e.attrs['data-pan-boundary']==='before'));
 outside.listeners.click();
 assert.ok(find('flow-'+weekRef+'-'+weekRecentAction));
 assert.ok(!chart.querySelectorAll('[data-pan-key]').some(e=>e.attrs['data-pan-boundary']));
 assert.equal(chart.attrs.viewBox,cleanHeight,'closing the scope restores the compact layout');
 // 24-hour zoom remains available; no seven-day chart option.
 buttons[2].listeners.click();
 assert.equal(ids['life-panorama-cursor'].max,'1440');
 assert.ok(find('flow-'+weekRef+'-'+weekRecentAction));
 assert.doesNotMatch(html,/data-panorama-span="10080"/);
 assert.ok(Number(chart.attrs.viewBox.split(' ').at(-1))<700);
 buttons[0].listeners.click();ids['life-panorama-now'].listeners.click();
 // Restore the original scenario for the remaining navigation tests.
 ui.setThoughts(retained,instant);ui.setFlow([]);ui.setDiary([...journalRows,oldRow]);ui.jump(oldRow.at);
 const scrub=ids['life-panorama-cursor'],nowButton=ids['life-panorama-now'];
 const range=()=>ids['life-panorama-range-label'].textContent;
 let historicalRange=range();
 assert.equal(ui.journalVisible(oldRow.at),true);
 assert.equal(ui.journalVisible(at(10)),false);
 scrub.value=String(scrub.max);scrub.listeners.input();
 assert.equal(range(),historicalRange,'the right edge of a historical window stays historical');
 assert.match(ids['life-panorama-snapshot-time'].textContent,/历史游标/);
 buttons[1].listeners.click();
 assert.equal(scrub.max,'120');
 assert.equal(ui.journalVisible(oldRow.at),true,'zoom keeps the selected portion of history in view');
 historicalRange=range();
 now+=5*60000;
 ui.setDiary([...journalRows,oldRow]);
 assert.equal(range(),historicalRange,'background refresh does not move a historical window');
 nowButton.listeners.click();
 assert.match(ids['life-panorama-snapshot-time'].textContent,/此刻/);
 const latestRange=range();
 assert.equal(ui.journalVisible(at(10)),true);

 const recentAction=()=>chart.querySelectorAll('[data-pan-key]').find(el=>el.dataset.panKey.startsWith('action-'+at(20)+'-'));
 const recentX=()=>Number(recentAction().children.find(el=>el.tagName==='circle').attrs.cx);
 const point=(x,y=90,pointerType='mouse')=>({pointerId:1,isPrimary:true,button:0,clientX:x,clientY:y,pointerType,target:{closest:()=>recentAction()}});
 let capture;
 chart.setPointerCapture=id=>{capture=id};
 const xBefore=recentX();
 chart.listeners.pointerdown(point(300));
 chart.listeners.pointermove(point(330));flushPan();
 assert.notEqual(range(),latestRange,'the range moves before the pointer is released');
 assert.ok(Math.abs(recentX()-xBefore-30)<.01,'drag moves chart content by the pointer displacement');
 assert.equal(capture,1);
 chart.listeners.pointermove(point(360));flushPan();
 assert.ok(Math.abs(recentX()-xBefore-60)<.01,'a second move continues within the same span');
 chart.listeners.pointermove(point(300));flushPan();
 assert.equal(range(),latestRange,'dragging back to the right-hand limit returns to the live view');
 chart.listeners.pointerup(point(300));
 assert.equal(chart.attrs['data-dragging'],undefined);
 chart.listeners.click({...point(300),detail:1});
 assert.equal(modal.open,false,'releasing a drag over a marker does not open it');
 chart.listeners.pointerdown(point(300));
 chart.listeners.pointerup(point(300));
 chart.listeners.click({...point(300),detail:1});
 assert.equal(modal.open,true,'a normal click still opens the marker');modal.close();

 const wheel=(deltaX,deltaY=0)=>{let handled=false;chart.listeners.wheel({deltaX,deltaY,deltaMode:0,preventDefault(){handled=true}});flushPan();return handled};
 assert.equal(wheel(0,100),false,'vertical wheel scrolling stays with the page');
 assert.equal(wheel(-80),true);assert.notEqual(range(),latestRange);
 assert.equal(wheel(80),true);assert.equal(range(),latestRange);
 viewport.focus=options=>{assert.equal(options?.preventScroll,true);ctx.document.activeElement=viewport};
 chart.getScreenCTM=()=>null;
 chart.listeners.click({target:{closest:()=>null}});
 assert.equal(ctx.document.activeElement,viewport,'clicking chart background gives it keyboard focus');
 const press=(key,target=viewport,extra={})=>{
  let handled=false;
  viewport.listeners.keydown({key,target,preventDefault(){handled=true},...extra});
  flushPan();return handled;
 };
 assert.equal(press('ArrowLeft',viewport,{altKey:true}),false,'browser navigation shortcuts are untouched');
 const focusedThought=find('instant-current');assert.ok(focusedThought);
 ctx.document.activeElement=focusedThought;
 assert.equal(press('ArrowLeft',focusedThought),true);
 assert.notEqual(range(),latestRange);
 assert.equal(find('instant-current'),undefined);
 assert.equal(ctx.document.activeElement,viewport,'focus returns to the chart when the focused node slides out');
 assert.equal(press('ArrowLeft'),true);
 assert.equal(press('ArrowRight'),true);
 assert.notEqual(range(),latestRange,'holding or repeating an arrow can continue after focus moves');
 assert.equal(press('ArrowRight'),true);
 assert.equal(range(),latestRange);

 const desktopBounds=chart.getBoundingClientRect.bind(chart);
 chart.getBoundingClientRect=()=>({...desktopBounds(),width:360,right:360});
 ui.render();
 assert.match(chart.attrs.viewBox,/^0 0 360 /,'the full time axis fits the narrow viewport');
 chart.listeners.pointerdown(point(130,90,'touch'));
 chart.listeners.pointermove(point(133,120,'touch'));
 chart.listeners.pointercancel(point(133,120,'touch'));flushPan();
 assert.equal(range(),latestRange,'a vertical touch gesture does not move the range');
 chart.listeners.pointerdown(point(130,90,'touch'));
 chart.listeners.pointermove(point(170,94,'touch'));flushPan();
 assert.notEqual(range(),latestRange,'a horizontal touch swipe moves the time window');
 chart.listeners.pointerup(point(170,94,'touch'));
 nowButton.listeners.click();assert.equal(range(),latestRange);
 chart.getBoundingClientRect=desktopBounds;ui.render();

 buttons[0].listeners.click();
 wheel(-10000000);
 const oldest=now-7*24*60*60000;
 assert.equal(scrub.max,'30');
 assert.equal(ui.journalVisible(oldest),true);
 assert.equal(ui.journalVisible(oldest-1),false);
 historicalRange=range();wheel(-10000000);
 assert.equal(range(),historicalRange,'the time window stops at the oldest supported time');
 ui.jump(at(15000));assert.match(message,/超出了/);
 assert.equal(range(),historicalRange);
 ui.setFlow([]);ui.setDiary(journalRows);
 now=NOW;
 nowButton.listeners.click();
 // A current thought formed before the selected range remains identifiable,
 // but is never displayed as a newly generated historical event.
 buttons[0].listeners.click()
 for(const explicitKeep of [true,false]){
   ui.setThoughts(retained,{...instant,receipt:'not-proposed-carried',explicitKeep})
   assert.match(ids['life-panorama-instant-status'].textContent,explicitKeep?/主动保留原来的念头/:/未记录新的表态/)
 }
 ui.setThoughts(retained,{...instant,at:at(50)})
 assert.match(find('instant-current').attrs['aria-label'],/范围前形成/)
 hover('instant-current');assert.match(tip.textContent,/真实经历之后的即时念头/)
 const live=find('instant-current');chart.listeners.click({target:{closest:()=>live}});assert.equal(modal.open,true);assert.match(content.textContent,/当前即时想法/);assert.match(content.textContent,/真实经历之后的即时念头/)
 ui.setThoughts(retained,{state:'released',text:'MUST NOT LEAK'});assert.notEqual(modal.open,true);assert.equal(content.textContent,'');assert.equal(tip.textContent,'');assert.equal(find('instant-current'),undefined);assert.match(ids['life-panorama-instant-status'].textContent,/已主动放下/)
 ui.setThoughts(retained,instant);hover('instant-current');hitTestAfterRedraw=true
 ui.setThoughts(retained,{...instant,text:'新的即时想法',at:at(3)});assert.equal(tip.hidden,false);assert.match(tip.textContent,/新的即时想法/);assert.doesNotMatch(tip.textContent,/真实经历之后的即时念头/)
 ui.setThoughts(null);assert.equal(tip.hidden,true);assert.equal(tip.textContent,'');assert.equal(find('instant-current'),undefined);assert.match(ids['life-panorama-instant-status'].textContent,/暂不可读/);hitTestAfterRedraw=false
 const dense=Array.from({length:12},(_,i)=>({id:'dense-'+i,text:'密集正文 '+i+' '.repeat(5)+'想法内容'.repeat(50),createdAt:at(5)+i,updatedAt:at(5)+i+10}))
 ui.setThoughts([],{state:'none'});const emptyHeight=chart.attrs.viewBox;
 ui.setThoughts(Array.from({length:120},(_,i)=>({id:'dormant-'+i,text:'旧想法 '+i,createdAt:at(600)+i,updatedAt:at(600)+i})),{state:'none'});
 assert.equal(chart.attrs.viewBox,emptyHeight,'120 dormant retained thoughts add zero chart height');
 const retainedMarkers=()=>chart.querySelectorAll('[data-pan-key]').filter(e=>e.attrs['data-retained-event-count']);
 assert.equal(retainedMarkers().length,0);assert.doesNotMatch(chart.textContent,/旧想法/);
 assert.equal(ids['life-panorama-expand'],undefined,'all-tracks expansion is retired; original attention page manages the ledger');
 ui.setThoughts(dense,{state:'none'});assert.doesNotMatch(chart.textContent,/密集正文/);
 const events=retainedMarkers(),cluster=events.find(e=>Number(e.attrs['data-retained-event-count'])>1);
 assert.ok(cluster,'simultaneous events are grouped');assert.equal(events.reduce((n,e)=>n+Number(e.attrs['data-retained-event-count']),0),24,'no event is dropped by grouping');
 assert.ok(events.length<24);assert.ok(events.every(e=>!e.dataset.panKey.startsWith('retained-dense-')));
 chart.listeners.click({target:{closest:()=>cluster}});
 assert.equal(content.querySelectorAll('.life-panorama-retained-open').length,Number(cluster.attrs['data-retained-event-count']),'every grouped event can be opened individually');
 assert.match(content.textContent,/修订前正文未保留/);
 content.querySelector('.life-panorama-retained-open').listeners.click();assert.match(content.textContent,/想法|正文未保留/);modal.close();
 chart.listeners.click({target:{closest:()=>cluster}});ui.setThoughts([],{state:'none'});
 assert.equal(modal.open,false,'ledger invalidation closes the cluster detail');assert.doesNotMatch(content.textContent,/密集正文/);
 // 24-hour view holds hundreds of exact events in bounded lanes, without
 // speculative local-body reads. One chosen detail is loaded on demand.
 buttons[1].listeners.click();nowButton.listeners.click();ui.setThoughts([],{state:'none'});
 const linked=Array.from({length:40},(_,i)=>{
   const ref=n=>String(1100+n).padStart(16,'0'),stamp=at(110-i*2);
   historyFixtures.set(ref(i),{at:stamp,expiresAt:NOW+10000,text:'短窗正文'+i});
   return {type:'context-evidence',kind:'instant-thought',code:'accepted',instantRef:ref(i),at:stamp,
     ...(i?{previousInstantRef:ref(i-1),semanticInstantRef:ref(i-1)}:{})};
 });
 ui.setFlow([{steps:linked.slice(0,9)}]);await new Promise(setImmediate);
 assert.equal((chart.textContent.match(/短窗正文/g)||[]).length,9);
 assert.equal(find('transition-'+linked[2].instantRef+'-'+linked[3].instantRef).attrs.visibility,'visible');
 const reads=historyCalls.length;
 ui.setFlow([{steps:linked}]);await new Promise(setImmediate);
 assert.ok(historyCalls.length-reads<=8);
 assert.equal((chart.textContent.match(/短窗正文/g)||[]).length,8);
 const groups=chart.querySelectorAll('[data-pan-key]').filter(e=>e.attrs['data-instant-event-count']);
 assert.equal(groups.reduce((n,e)=>n+Number(e.attrs['data-instant-event-count']),0),40);
 assert.equal(find('transition-'+linked[4].instantRef+'-'+linked[5].instantRef).attrs.visibility,'visible');
 assert.ok(Number(chart.attrs.viewBox.split(' ').at(-1))<720);
 chart.listeners.click({target:{closest:()=>groups[0]}});
 assert.match(content.textContent,/短窗正文4/);assert.match(content.textContent,/接续/);modal.close();
 ui.setFlow([]);
 buttons[2].listeners.click();nowButton.listeners.click();
 await new Promise(setImmediate);
 const historyBefore=historyCalls.length,instantEvents=Array.from({length:200},(_,i)=>{
   const ref=(500+i).toString(16).padStart(16,'0'),stamp=at(90)+i;
   historyFixtures.set(ref,{at:stamp,expiresAt:NOW+10000,text:'精准历史 '+ref});
   return {type:'context-evidence',kind:'instant-thought',code:'accepted',instantRef:ref,at:stamp};
 });
 ui.setFlow([{steps:instantEvents}]);ui.setThoughts([],{state:'none'});
 const markers=chart.querySelectorAll('[data-pan-key]').filter(e=>e.attrs['data-instant-event-count']);
 assert.equal(markers.reduce((n,e)=>n+Number(e.attrs['data-instant-event-count']),0),200);
 assert.ok(Number(chart.attrs.viewBox.split(' ').at(-1))<700);assert.equal(historyCalls.length,historyBefore);
 const group=markers.find(e=>Number(e.attrs['data-instant-event-count'])>1);
 chart.listeners.click({target:{closest:()=>group}});assert.equal(content.querySelectorAll('.life-panorama-instant-open').length,Number(group.attrs['data-instant-event-count']));
 assert.equal(historyCalls.length,historyBefore);
 content.querySelector('.life-panorama-instant-open').listeners.click();await new Promise(setImmediate);
 assert.match(content.textContent,/精准历史/);assert.equal(historyCalls.length,historyBefore+1);modal.close();
 ui.setFlow([]);
 buttons[1].listeners.click();ids['life-panorama-now'].listeners.click();ui.setThoughts(retained,instant);hover('revised-r');ui.setThoughts([]);assert.equal(tip.hidden,true);assert.equal(tip.textContent,'');assert.doesNotMatch(chart.textContent,/当前版本/);assert.doesNotMatch(history.textContent,/当前版本/)
 ui.setMood(null);ui.setDiary(null);assert.match(ids['life-panorama-snapshot-action'].textContent,/暂不可读/);assert.equal(ui.journalVisible(at(60)),false)
 assert.ok(maxHistoryConcurrent<=4,'chart and story share bounded in-flight calls');
 outside.listeners.click();ui.clear();assert.equal(outside.attrs['aria-pressed'],'false');assert.match(ids['life-panorama-status'].textContent,/等待真实记录/);assert.equal(history.hidden,true);assert.ok(filters>0)
})

test('flow projects historical nodes and explicit linked receipts without private prose',()=>{
 const ref='a'.repeat(16),other='b'.repeat(16);
 const result=projection.flow([{thoughtFlow:{events:[
 {at:at(5),type:'context-evidence',kind:'instant-thought',code:'accepted',instantRef:ref,text:'PRIVATE'},
 {at:at(4),type:'context-evidence',kind:'instant-thought',code:'accepted',instantRef:other},
 {at:at(3),type:'model-choice',action:'observe_video',thoughtLink:'instant',instantRef:ref},
 {at:at(2),type:'action-result',action:'observe_video',result:'verified'},
 {at:at(1),type:'model-choice',action:'observe_video'},
 {at:NOW,type:'action-result',action:'observe_video',result:'verified'}]}}]);
 assert.equal(result.thoughts.length,2);assert.equal(result.links.length,1);assert.equal(result.links[0].ref,ref);assert.doesNotMatch(JSON.stringify(result),/PRIVATE/);
 assert.equal(projection.flow([]).thoughts.length,0);
 assert.doesNotMatch(html,/id="life-thought-flow"/);
});

test('a recorded pick and an observation are independent original endpoints of one choice',()=>{
 const [ref,actionRef,selectionRef]=['1','2','3'].map(x=>x.repeat(16));
 const choice={type:'model-choice',action:'observe_video',actionRef,instantRef:ref,thoughtLink:'instant',at:at(10)};
 const picked={type:'context-evidence',kind:'video-selection',code:'selection-recorded',action:choice.action,actionRef,selectionRef,at:at(9)};
 const seen={type:'action-result',action:choice.action,actionRef,result:'visual-read-verified',at:at(8)};
 const diary=[{title:'入选',selectionRef,at:at(9)},{title:'原观察',actionRef,at:at(8)},{title:'近邻',at:at(8)}];
 const project=(events,fields={})=>projection.flow([{thoughtFlow:{events,...fields}}]).links;
 const exact=project([choice,picked,seen]),evidence=projection.actionEvidence(exact,diary);
 assert.deepEqual(clone([...evidence.values()].map(row=>row.title)),['入选','原观察']);
 assert.deepEqual(clone([...projection.actionEvidence(project([choice,picked]),diary).values()].map(row=>row.title)),['入选']);
 assert.equal(projection.actionEvidence(project([choice,picked],{incomplete:true}),diary).size,0);
 assert.equal(projection.actionEvidence(project([choice,{...picked,actionRef:ref}]),diary).size,0);
 assert.equal(projection.actionEvidence(project([choice,picked]),[...diary,{...diary[0]}]).size,0);
});

test('a focus batch links each verified window to its own receipt via the exact parent choice',()=>{
 const [ref,parent,a,b,other]=['1','2','3','4','5'].map(x=>x.repeat(16));
 const choice={type:'model-choice',action:'focus_video',actionRef:parent,instantRef:ref,thoughtLink:'instant',at:at(10)};
 const focused=actionRef=>({type:'action-result',action:'focus_video',actionRef,parentActionRef:parent,result:'focused-visual-read-verified',at:at(9)});
 const result=projection.flow([{steps:[choice,focused(a),focused(b),{...focused(other),parentActionRef:other}]}]);
 assert.deepEqual(clone(result.links.map(link=>[link.actionRef,link.exactExecution])),[[a,true],[b,true]]);
 const older=projection.flow([{steps:[choice,{...focused(a),parentActionRef:null}]}]);
 assert.equal(older.links.length,0);
});

test('only model-declared semantic continuation forms a thought story; storage replacement alone never does',()=>{
 const a='a'.repeat(16),b='b'.repeat(16),c='c'.repeat(16),d='d'.repeat(16),e='e'.repeat(16);
 const event=(ref,time,previousInstantRef,semanticInstantRef)=>({type:'context-evidence',kind:'instant-thought',code:'accepted',instantRef:ref,at:time,previousInstantRef,semanticInstantRef});
 const result=projection.flow([{steps:[event(a,at(9)),event(b,at(8),a,a),event(c,at(7),b),event(d,at(6),c,a),event(e,at(5),'private prose','private prose')]}]);
 assert.deepEqual(clone(result.transitions),[{from:a,to:b,at:at(8)}]);
 assert.deepEqual(clone(projection.story(result,{kind:'instant-history',ref:c,at:at(7)},[],{})).map(x=>x.ref),[c]);
 assert.doesNotMatch(JSON.stringify(result),/private prose/);
});

test('one story interleaves real journal records and explicit thought transitions without inventing missing records',()=>{
 const [a,b,c,unrelated,actionRef,solitude,unverified]='abcdef9'.split('').map(x=>x.repeat(16));
 const thought=(instantRef,minutes,previousInstantRef)=>({type:'context-evidence',kind:'instant-thought',code:'accepted',instantRef,at:at(minutes),previousInstantRef,semanticInstantRef:previousInstantRef});
 const execution=(instantRef,actionRef,action,result,minutes)=>[
  {type:'model-choice',actionRef,instantRef,action,at:at(minutes+1)},
  {type:'execution-result',actionRef,action,result,at:at(minutes)}
 ];
 const flow=projection.flow([{steps:[
  thought(a,10),thought(b,8,a),thought(c,4,b),thought(unrelated,3),
  ...execution(a,actionRef,'observe_video','verified',9),
  ...execution(c,solitude,'consider_inner_life','inner-life-considered',2),
  ...execution(c,unverified,'observe_video','verified',1)
 ]}]);
 const diary=[{actionRef,at:at(9),title:'同次观察'},{at:at(1),title:'只有时间相同'}];
 const detail={kind:'instant-history',ref:c,at:at(4)};
 const rows=clone(projection.story(flow,detail,diary,{state:'unavailable'}));
 assert.deepEqual(rows.map(r=>[r.kind,r.at]),[['instant',at(10)],['action',at(9)],['instant',at(8)],['instant',at(4)]]);
 assert.deepEqual(rows.filter(r=>r.selected).map(r=>r.ref),[c]);
 assert.equal(rows[1].row.title,'同次观察');
 assert.equal(projection.story(flow,detail,[...diary,{...diary[0]}],{}).some(r=>r.kind==='action'),false);
 assert.equal(projection.story(flow,detail,[...diary,{actionRef:solitude,at:at(2),title:'独处手账'}],{}).at(-1).row.title,'独处手账');
 assert.equal(projection.story(flow,detail,[],{}).some(r=>r.kind==='action'),false);
});

test('only a unique original row supplies a thought relationship endpoint',()=>{
 const [thoughtRef,actionRef,otherRef]=['1','2','3'].map(x=>x.repeat(16));
 const choice={type:'model-choice',at:at(9),instantRef:thoughtRef,action:'inspect_video_discussion',thoughtLink:'instant',actionRef};
 const result={type:'action-result',at:at(8),action:choice.action,actionRef,result:'verified-discussion-read'};
 const project=(steps,fields={})=>projection.flow([{thoughtFlow:{events:steps,...fields}}]).links;
 const diary=[{at:at(8),title:'时间相同的其他行为',actionRef:otherRef}];
 const exact=project([choice,result]);
 assert.equal(projection.actionEvidence(exact,diary).size,0);
 assert.equal(projection.actionEvidence(exact,null).size,0);
 const matching={at:at(7),title:'同一执行的手账条目',actionRef};
 assert.equal(projection.actionEvidence(exact,[matching]).get(actionRef),matching);
 assert.equal(projection.actionEvidence(exact,[matching,{...matching}]).size,0);
 for(const links of [
   project([choice,{...result,actionRef:otherRef}]),
   project([{...choice,actionRef:undefined},result]),
   project([{...choice,thoughtLink:'not-proposed'},result]),
   project([choice,{...result,result:'discussion-read-unverified'}]),
   project([{...choice,action:'observe_video'},{...result,action:'observe_video'}]),
   project([choice,result],{incomplete:true}),
   project([choice])
 ])assert.equal(projection.actionEvidence(links,diary).size,0);
});

test('owner reconsideration associates the actual newly offered instant thought, not an invented cause',()=>{
 const a='a'.repeat(16),b='b'.repeat(16);
 const events=[{at:at(9),type:'context-evidence',kind:'instant-thought',code:'accepted',instantRef:a},
 {at:at(8),type:'context-evidence',kind:'instant-thought',code:'accepted',instantRef:b,previousInstantRef:a},
 {at:at(7),type:'model-choice',action:'talk_to_owner',instantRef:a,thoughtLink:'instant'},
 {at:at(6),type:'context-evidence',kind:'instant-thought',code:'offered-for-owner-contact',instantRef:b,text:'PRIVATE'},
 {at:at(5),type:'execution-result',action:'talk_to_owner',result:'owner-chat-skipped'}];
 const result=projection.flow([{thoughtFlow:{events}}]);
 assert.equal(result.links.length,2);assert.equal(result.links.find(x=>x.ref===b).reconsideration,true);assert.equal(result.links.find(x=>x.ref===b).explicit,false);assert.equal(result.links.find(x=>x.ref===a).explicit,true);assert.doesNotMatch(JSON.stringify(result),/PRIVATE/);
 assert.equal(projection.flow([{thoughtFlow:{events,incomplete:true}}]).links.length,0);
 assert.equal(projection.flow([{thoughtFlow:{events:events.slice(0,-1)}}]).links.length,0);
 const unrelated=[...events.slice(0,-1),{at:at(5),type:'model-choice',action:'skip'},events.at(-1)];
 assert.equal(projection.flow([{thoughtFlow:{events:unrelated}}]).links.length,0);
 const noPrevious=[...events.slice(0,2),{at:at(7),type:'model-choice',action:'talk_to_owner'},...events.slice(3)];
 assert.equal(projection.flow([{thoughtFlow:{events:noPrevious}}]).links[0].ref,b);
});

test('retained lifecycle and exact voluntary action links remain anonymous, including delayed public observation',()=>{
 const a='a'.repeat(16),b='b'.repeat(16),actionRef='c'.repeat(16);
 const events=[
  {type:'context-evidence',kind:'retained-thought-lifecycle',code:'retained',retainedRef:b,at:at(9),text:'PRIVATE'},
  {type:'context-evidence',kind:'retained-thought-lifecycle',code:'revised',retainedRef:b,at:at(8)},
  {type:'model-choice',action:'participate_discussion',instantRef:a,retainedRef:b,thoughtLink:'retained',at:at(7)},
  {type:'action-result',action:'participate_discussion',result:'discussion-choice-delegated',actionRef,at:at(6)},
  {type:'context-evidence',kind:'retained-thought-lifecycle',code:'released',retainedRef:b,at:at(5)}];
 const confirmation={type:'execution-result',action:'participate_discussion',delivery:'public-observed',actionRef,at:at(4)};
 const result=projection.flow([{trigger:'comment-public-check',thoughtFlow:{events:[confirmation]}},{thoughtFlow:{events}}]);
 assert.deepEqual(clone(result.retained.map(r=>r.code)),['retained','revised','released']);
 assert.equal(result.links.length,2);assert.equal(result.links.filter(r=>r.ref===b&&r.explicit).length,1);
 assert.equal(result.links.filter(r=>r.ref===a&&!r.explicit).length,1);assert.ok(result.links.every(link=>link.delivery==='public-observed'));
 assert.doesNotMatch(JSON.stringify(result),/PRIVATE/);
 assert.equal(projection.flow([{thoughtFlow:{events,incomplete:true}}]).links.length,0);
 assert.equal(projection.flow([{steps:[{...events[2],thoughtLink:'not-proposed'},events[3]]}]).links.some(r=>r.ref===b),false);
});

test('original host expression is the thought story endpoint for both queued and unknown original transport',()=>{
 const [ref,actionRef,receiptRef]=['a','b','c'].map(x=>x.repeat(16));
 for(const result of ['owner-chat-queued','owner-chat-unknown','owner-contact-branch-queued','owner-contact-branch-unknown']){
  const transport=result.endsWith('unknown')?'unknown':'queued';
  const flow=projection.flow([{thoughtFlow:{events:[
   {type:'context-evidence',kind:'instant-thought',code:'accepted',at:at(9),instantRef:ref},
   {type:'model-choice',at:at(8),action:'talk_to_owner',instantRef:ref,thoughtLink:'instant',actionRef},
   {type:'execution-result',at:at(7),action:'talk_to_owner',result,actionRef}
  ]}}]);
  const receipt={receiptRef,actionRef,at:at(5),expression:'text-observed',transport};
  const rows=buildLifeTimeline({now:NOW,ownerExpressionEvidence:[receipt]});
  const diary=projection.diary(rows);
  const story=projection.story(flow,{kind:'instant-history',ref,at:at(9)},diary,{state:'unavailable'});
  const item=story.find(r=>r.kind==='action');
  assert.ok(item,result);assert.equal(item.at,at(5));assert.equal(item.row.title,'在主 Session 自主表达了想法');
  assert.match(item.row.detail,/不能证明主人收到或阅读/);
  assert.match(item.row.detail,transport==='unknown'?/原请求结果仍未知/:/原请求已受理/);
  const legacy=projection.diary(buildLifeTimeline({now:NOW,ownerExpressionEvidence:[{...receipt,actionRef:undefined}]}));
  assert.equal(projection.actionEvidence(flow.links,legacy).size,0);
 }
});

test('retained origin, earlier branch and explicit release form an evidence-only story without unrelated sibling leakage',()=>{
 const [root,a,b,c,other]='abcde'.split('').map(x=>x.repeat(16))
 const e=(ref,minutes,extra={})=>({type:'context-evidence',kind:'instant-thought',code:'accepted',instantRef:ref,at:at(minutes),...extra})
 const rows=[{type:'context-evidence',kind:'retained-thought-lifecycle',code:'retained',retainedRef:root,at:at(12)},e(a,11,{semanticRetainedRef:root}),e(b,10,{previousInstantRef:a,semanticInstantRef:a}),e(c,9,{previousInstantRef:b,semanticEarlierRef:a}),e(other,8,{semanticRetainedRef:root}),{type:'context-evidence',kind:'instant-thought',code:'released',instantRef:c,at:at(7)},{type:'context-evidence',kind:'retained-thought-lifecycle',code:'released',retainedRef:root,at:at(6)}]
 const f=projection.flow([{steps:rows}]);assert.deepEqual(clone(f.transitions),[{from:a,to:b,at:at(10)},{from:a,to:c,at:at(9)}]);assert.equal(f.retainedTransitions.length,2)
 const branch=projection.story(f,{kind:'instant-history',ref:b,at:at(10)},[],{});assert.deepEqual(clone(branch.filter(x=>x.kind==='instant').map(x=>x.ref)),[a,b,c]);assert.ok(branch.some(x=>x.kind==='instant-release'&&x.ref===c));assert.ok(!branch.some(x=>x.ref===other));assert.ok(branch.some(x=>x.code==='released'))
 const whole=projection.story(f,{kind:'retained-history',ref:root,at:at(6)},[],{});assert.ok(whole.some(x=>x.ref===other));assert.equal(whole.filter(x=>x.kind==='action').length,0)
})


test('committed reverse provenance links only an actual prior instant to exact retain/revise events',()=>{
 const [a,b,r,other,missing]='abcde'.split('').map(x=>x.repeat(16))
 const instant=(instantRef,at)=>({type:'context-evidence',kind:'instant-thought',code:'accepted',instantRef,at})
 const lifecycle=(retainedRef,at,code,instantRef)=>({type:'context-evidence',kind:'retained-thought-lifecycle',code,retainedRef,instantRef,at})
 const f=projection.flow([{thoughtFlow:{incomplete:false,events:[instant(a,at(10)),instant(b,at(9)),lifecycle(r,at(8),'retained',a),lifecycle(r,at(7),'revised',b),lifecycle(r,at(6),'released',b),lifecycle(other,at(5),'retained',missing)]}}])
 assert.deepEqual(clone(f.retainedOrigins.map(({from,to,code})=>({from,to,code}))),[{from:a,to:r,code:'retained'},{from:b,to:r,code:'revised'}])
 const long=projection.story(f,{kind:'retained-history',ref:r,at:at(8)},[],{})
 assert.deepEqual(clone(long.filter(x=>x.kind==='instant').map(x=>x.ref)),[a,b])
 assert.equal(long.filter(x=>x.instantOrigin===true).length,2)
 const branch=projection.story(f,{kind:'instant-history',ref:a,at:at(10)},[],{})
 assert.ok(branch.some(x=>x.instantOrigin&&x.code==='retained'));assert.ok(!branch.some(x=>x.ref===b));assert.ok(!branch.some(x=>x.instantOrigin&&x.code==='revised'))
 const incomplete=projection.flow([{thoughtFlow:{incomplete:true,events:[instant(a,at(10)),lifecycle(r,at(8),'retained',a)]}}])
 assert.equal(incomplete.retainedOrigins.length,0)
})

test('public discussion direction and attempted handoff remain local intentions; only separate verified receipt is a comment',()=>{
 const lifeDecisions=[
  {at:at(9),mode:'active',action:'socialize_public',result:'episode-considered',continuationState:'continued',continuationResultCode:'step-verified'},
  {at:at(8),mode:'active',action:'socialize_public',result:'episode-considered',continuationResultCode:'discussion-choice-delegated'},
  {at:at(7),mode:'active',action:'socialize_public',result:'episode-considered',continuationResultCode:'discussion-choice-not-delegated'},
 ];
 const rows=buildLifeTimeline({now:NOW,lifeDecisions});
 assert.equal(rows.length,3);assert.ok(rows.every(row=>row.type==='life-consider'&&row.label==='交流意向'));
 assert.match(rows.find(row=>Date.parse(row.at)===at(9)).title,/未确认发言/);
 assert.match(rows.find(row=>Date.parse(row.at)===at(8)).detail,/不代表真实发出或送达/);
 assert.match(rows.find(row=>Date.parse(row.at)===at(7)).detail,/没有确认发送新评论/);
 assert.ok(projection.diary(rows).every(row=>row.group==='choice'));
 const confirmed=buildLifeTimeline({now:NOW,lifeDecisions:[...lifeDecisions,{at:at(6),mode:'active',action:'verified_write',result:'verified-action',verifiedActionKind:'video_comment'}]});
 assert.equal(confirmed.filter(row=>row.type==='life-write').length,1);
 assert.equal(confirmed.filter(row=>row.type==='life-consider').length,3);
 assert.match(confirmed.find(row=>row.type==='life-write').title,/留了言/);
});

test('management timeline suppresses ordinary selection receipts but retains owner and actual read actions',()=>{
 const now=Date.now(),d=new Date(now),day=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')
 const watched=[{bvid:'BV1234567890',day,title:'仅入选',picked:true,observedAt:now},{bvid:'BV0987654321',day,title:'未选中',picked:false,observedAt:now},{bvid:'BV1111111111',day,title:'主人指定查看',picked:false,status:'主人指定观看',observedAt:now}]
 const rows=buildLifeTimeline({watched,now,includeSelectionLedger:false})
 assert.equal(rows.filter(r=>r.type==='video').length,1)
 assert.equal(rows.find(r=>r.type==='video').bvid,'BV1111111111')
 assert.equal(watched.length,3)
 const index=readFileSync(new URL('../index.js',import.meta.url),'utf8')
 assert.match(index,/buildLifeTimeline\(\{[^\n]+includeSelectionLedger:false\}/)
})

test('学习轨道只投影有时间的回执，读续段一次，区分阻塞、尝试与工具结果',()=>{
 const step=(kind,code)=>({at:NOW,type:'context-evidence',kind,code,title:'SECRET'})
 const start=step('study-window','offered')
 const row={steps:[start],thoughtFlow:{events:[start,step('study-tool','pwsh'),step('study-composition','native-program-error'),step('study-entry','SECRET')],incomplete:true}}
 const data=projection.flow([row,{steps:[{at:at(1),type:'blocked',code:'planner-ledger-busy'}]},{steps:[step('study-motivation','offered')]}]).studies
 assert.equal(data.length,3)
 assert.match(data[0].label,/锁占用/)
 assert.equal(data[1].steps.length,3)
 assert.equal(data[1].level,4)
 assert.ok(data[1].partial)
 assert.equal(data[2].level,0)
 const [pending,complete]=projection.flow([
   {steps:[step('study-request','write')]},
   {steps:[step('study-request','write'),step('study-tool','write'),step('study-cognition','recognize-empty')]}
 ]).studies
 assert.equal(pending.level,4)
 assert.match(pending.label,/执行结果未知/)
 assert.equal(complete.level,3)
 assert.equal(complete.steps.at(-1).label,'再认 · 没有结果')
 assert.doesNotMatch(JSON.stringify(data),/SECRET/)
})

test('同一轮同题两次写入逐笔核对，不拿第二份回执填补第一次请求',()=>{
 const step=(kind,i)=>({at:NOW,type:'context-evidence',kind,code:'write',studyRef:'a'.repeat(24),studyBase:1,operationRef:String(i).repeat(32)})
 const [row]=projection.flow([{steps:[step('study-request',1),step('study-request',2),step('study-tool',2)]}]).studies
 assert.equal(row.level,4)
 assert.equal(row.steps.filter(s=>s.label.includes('执行结果未知')).length,1)
 assert.equal(row.steps.at(-1).ref,'a'.repeat(24))
})
