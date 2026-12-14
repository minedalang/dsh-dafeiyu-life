import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import vm from 'node:vm'
import {systemHealthSnapshot} from '../lib/system-health-projection.mjs'

test('正常五分钟哨兵间隔不被误报为 B站限流',()=>{
  const now=1_800_000_000_000
  const result=systemHealthSnapshot({now,scheduler:{running:true,readBudget:{blocked:false,dmListRateLevel:0,
    dmUnreadNextAt:now+4*60_000},networkBackoff:{dm:{allowed:true},replies:{allowed:true},mentions:{allowed:true}},checks:{dm:{enabled:true,lastResult:'completed'}}}})
  assert.equal(result.channels.find(x=>x.id==='dm')?.state,'unknown')
  assert.equal(result.issues.some(x=>x.id==='network'),false)
})

test('DM 自适应哨兵间隔在 -509 后继续显示保护状态，即使全局短冷却已结束',()=>{
  const now=1_800_000_000_000
  const result=systemHealthSnapshot({now,scheduler:{running:true,readBudget:{blocked:false,dmListRateLevel:2,
    dmUnreadNextAt:now+15*60_000},networkBackoff:{dm:{allowed:false,category:'rate-limit',nextAt:now+10*60_000,streak:2}},
    checks:{dm:{enabled:true,lastResult:'completed'}}}})
  const dm=result.channels.find(x=>x.id==='dm')
  assert.equal(dm.state,'backoff')
  assert.equal(dm.retryAt,now+15*60_000)
  assert.match(dm.detail,/自适应间隔/)
})


test('explicit DM restriction appears in health projection with no automatic retry',()=>{
  const expected=Date.parse('2026-12-11T20:00:00+08:00')
  const result=systemHealthSnapshot({now:expected+1000,scheduler:{running:true},dmRestriction:{blocked:true,observed:true,platformCode:137014,observedAt:expected-60000,estimatedRecoveryAt:expected}})
  const issue=result.issues.find(x=>x.id==='platform-dm-send')
  assert.equal(issue.severity,'critical');assert.equal(issue.retryAt,0)
  assert.match(issue.detail,/北京时间/);assert.match(issue.detail,/20:00/);assert.match(issue.detail,/不会自动补发/)
  assert.equal(result.issues.some(x=>x.id==='network'),false)
})


test('channel counts drive existing alert including historical POST evidence, but not a new ban or retry',()=>{
 const send={channels:{dm:{uncertain:1,latestFailure:{at:1000000,postCode:137014}},comment:{uncertain:2}}}
 const health=systemHealthSnapshot({send});const issue=health.issues.find(x=>x.id==='send')
 assert.match(issue.detail,/私信 1 笔、评论 2 笔/);assert.match(issue.detail,/POST 返回错误码 137014/);assert.equal(issue.retryAt,0)
 assert.equal(health.issues.some(x=>x.id==='platform-dm-send'),false)
 assert.equal(systemHealthSnapshot({send:{channels:{dm:{confirmed:2,uncertain:0},comment:{uncertain:0}}}}).issues.some(x=>x.id==='send'),false)
 assert.equal(systemHealthSnapshot({send:{uncertain:1}}).issues.some(x=>x.id==='send'),true)
})

test('native WebSocket health separates current proof and private data',()=>{
 const receive={receiveSource:'native',nativeReceive:{phase:'push',connected:true,heartbeatConfirmed:true,sameAccountNotification:false,privatePayload:'PRIVATE_TEST'}}
 const c=systemHealthSnapshot({browserReceive:receive,scheduler:{running:true,notificationTransport:{dm:'push',social:'http'}}}).channels.find(x=>x.id==='websocket-receive')
 assert.equal(c.state,'ok');assert.equal(c.productionReady,true);assert.match(c.detail,/计数交接/);assert.match(c.detail,/尚未观察同账号通知/);assert.doesNotMatch(JSON.stringify(c),/PRIVATE_TEST/)
 const verifying=systemHealthSnapshot({browserReceive:{...receive,nativeReceive:{...receive.nativeReceive,connected:false,busy:true}}}).channels.find(x=>x.id===c.id);assert.equal(verifying.productionReady,false);assert.match(verifying.statusLabel,/心跳正常/)
})

test('production health chip helper keeps selected detail open until explicit dismissal',()=>{
 const js=readFileSync(new URL('../lib/management-console.js',import.meta.url),'utf8');
 const start=js.indexOf('  let activeHealthBubble=null,healthExpanded=false;'),end=js.indexOf('  const loadSystemHealth=async',start);assert.ok(start>=0&&end>start);
 const element=(tag,text='',className='')=>({tag,text,className,children:[],attributes:{},dataset:{},style:{},events:{},offsetWidth:220,offsetHeight:60,
  append(...rows){for(const row of rows){row.parentElement=this;this.children.push(row)}},setAttribute(k,v){this.attributes[k]=v},addEventListener(k,v){this.events[k]=v},
  contains(target){return this===target||this.children.some(x=>x.contains(target))},getBoundingClientRect(){return {left:280,top:100,bottom:130}},focus(){this.focused=true}});
 const document=element('document'),window={...element('window'),innerWidth:400,innerHeight:300},channels=element('div');
 const toggle=element('button');const ctx={document,window,node:element,channels,$:id=>id==='life-health-toggle'?toggle:channels};vm.createContext(ctx);
 vm.runInContext(js.slice(start,end)+`\naddHealthChip(channels,{id:'websocket-receive',label:'WebSocket 实时接收',state:'ok'},'已连接','生产推送仍待就绪');addHealthChip(channels,{id:'dm',label:'私信接收',state:'unknown'},'待观察','详情');`,ctx);
 const [a,b]=channels.children,[chip,bubble]=a.children,[other,otherBubble]=b.children;
 assert.equal(chip.tag,'button');assert.equal(chip.children.length,2);assert.equal(bubble.hidden,true);chip.events.click();assert.equal(bubble.hidden,false);assert.equal(chip.attributes['aria-expanded'],'true');assert.equal(bubble.style.left,'172px');
 assert.equal(a.events.pointerleave,undefined);assert.equal(a.events.focusout,undefined);assert.equal(bubble.hidden,false);window.events.scroll();assert.equal(bubble.hidden,false);other.events.click();assert.equal(bubble.hidden,true);assert.equal(otherBubble.hidden,false);
 b.events.keydown({key:'Escape',stopPropagation(){}});assert.equal(otherBubble.hidden,true);assert.equal(other.focused,true);
 other.events.click();document.events.pointerdown({target:channels});assert.equal(otherBubble.hidden,true);
 vm.runInContext('applyHealthVisibility()',ctx);assert.equal(a.hidden,false);assert.equal(b.hidden,true);assert.equal(toggle.attributes['aria-expanded'],'false');toggle.events.click();assert.equal(b.hidden,false);assert.equal(toggle.attributes['aria-expanded'],'true');toggle.events.click();assert.equal(b.hidden,true);

});

test('paused replies, current push and historical notification failures are separate health facts',()=>{
 const now=1800000000000,row={enabled:true,lastResult:'error',lastFinishedAt:now-5000},scheduler={running:true,repliesPaused:true,notificationTransport:{dm:'http',social:'push',observedAt:now},checks:{dm:{enabled:true,lastResult:'completed',lastFinishedAt:now},replies:row,mentions:row}}
 const h=systemHealthSnapshot({now,scheduler}),c=id=>h.channels.find(x=>x.id===id)
 assert.equal(c('replies').label,'评论通知接收');assert.equal(c('mentions').label,'@ 通知接收');assert.equal(c('replies').state,'ok');assert.equal(c('mentions').statusLabel,'实时接收');assert.equal(c('interaction-replies').statusLabel,'已暂停');assert.match(c('replies').detail,/不代表回复送达/)
 const actual=systemHealthSnapshot({now,scheduler:{...scheduler,notificationTransport:{dm:'http',social:'http'}}});assert.equal(actual.channels.find(x=>x.id==='replies').statusLabel,'上次计数失败')
 const off=systemHealthSnapshot({now,masterEnabled:false,scheduler:{...scheduler,running:false},vision:{configured:true,ok:false,at:now},planner:{running:false,modelRetryAt:now+10000},lifeExpected:true});assert.ok(off.channels.every(x=>x.state==='disabled'));assert.equal(off.issues.length,0)
 const waiting=systemHealthSnapshot({now,scheduler:{...scheduler,notificationTransport:{dm:'blocked',social:'blocked'}},browserReceive:{nativeReceive:{phase:'http'},diagnostics:{phase:'blocked',receiveRestriction:{}}}});assert.ok(waiting.issues.some(x=>x.id==='receive'))
 const stopped=systemHealthSnapshot({now,browserReceive:{nativeReceive:{phase:'http'}}});assert.ok(!stopped.issues.some(x=>x.id==='receive'))
})

test('native HTTP fallback health exposes retry without overriding persisted protection',()=>{
 const n={phase:'http',retryAt:1800003600000,awaitHttp:true};const get=(nativeReceive,diagnostics)=>systemHealthSnapshot({browserReceive:{nativeReceive,diagnostics}}).channels.find(x=>x.id==='websocket-receive');
 const waiting=get(n);assert.match(waiting.statusLabel,/HTTP 备用/);assert.match(waiting.detail,/下次恢复检查/);assert.equal(waiting.productionReady,false);
 const blocked=get(n,{phase:'blocked'});assert.doesNotMatch(blocked.detail,/下次恢复检查/);assert.match(blocked.detail,/不通过 HTTP 绕过/);assert.equal(blocked.productionReady,false)
})

 test('bound main Session availability is an attention chip only when unavailable; no inference from private data',()=>{
 for(const [targetState,state,attention] of [['live','ok',false],['not-loaded','failed',true],['archived','failed',true],['unavailable','unknown',true],['unbound','disabled',false]]){
  const result=systemHealthSnapshot({mainSession:{targetState,secret:'PRIVATE_SESSION'}}),c=result.channels.find(x=>x.id==='main-session');assert.equal(c.state,state);assert.equal(c.attention,attention);assert.equal(result.issues.some(x=>x.id==='main-session'),attention);assert.doesNotMatch(JSON.stringify(result),/PRIVATE_SESSION/);if(targetState==='not-loaded')assert.match(c.detail,/打开已绑定的原会话/)
 }
 assert.equal(systemHealthSnapshot().channels.some(x=>x.id==='main-session'),false)
 })
