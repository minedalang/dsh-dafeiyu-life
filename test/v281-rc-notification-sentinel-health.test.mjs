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

test('WebSocket health separates current receiver and last scheduler mode, with no private payload',()=>{
  const now=1_800_000_000_000
  const browserReceive={phase:'receiving',diagnostics:{phase:'push',identity:'verified',connection:'receiving',productionConnected:true,observerAttached:true,lastFrameAt:now-1000,lastOfficialHintAt:now-2000,receivedFrames:8,officialHints:2,privatePayload:'PRIVATE_TEST'}}
  const scheduler={running:true,notificationTransport:{dm:'push',social:'http',observedAt:now-100},checks:{dm:{enabled:true},replies:{enabled:true}}}
  const c=systemHealthSnapshot({now,browserReceive,scheduler}).channels.find(x=>x.id==='websocket-receive')
  assert.equal(c.state,'ok');assert.equal(c.statusLabel,'已连接');assert.equal(c.lastAt,now-1000);assert.equal(c.lastHintAt,now-2000);assert.equal(c.receivedFrames,8);assert.equal(c.officialHints,2)
  assert.match(c.detail,/私信调度：WebSocket；互动调度：HTTP/);assert.doesNotMatch(JSON.stringify(c),/PRIVATE_TEST/)
  const paused=systemHealthSnapshot({now,browserReceive,scheduler:{...scheduler,checks:{dm:{enabled:false},replies:{enabled:false},mentions:{enabled:false}}}}).channels.find(x=>x.id===c.id)
  assert.match(paused.detail,/私信调度：监听暂停；互动调度：监听暂停/)
  const unobserved=systemHealthSnapshot({now,browserReceive,scheduler:{running:true,notificationTransport:{dm:'http',social:'http',observedAt:0}}}).channels.find(x=>x.id===c.id)
  assert.match(unobserved.detail,/私信调度：待观察；互动调度：待观察/)
})

test('WebSocket health does not confuse handshake, frame, listener, refusal, or historical evidence with production connection',()=>{
  const c=(phase,diagnostics,extra={})=>systemHealthSnapshot({browserReceive:{phase,diagnostics,...extra}}).channels.find(x=>x.id==='websocket-receive')
  assert.equal(c('receive-starting',{connection:'handshake-confirmed'},{busy:true}).statusLabel,'握手成功，等待收帧')
  const connected=c('receive-starting',{connection:'receiving',identity:'verified',observerAttached:true,dmBaseline:false,socialBaseline:false},{busy:true});assert.equal(connected.statusLabel,'已连接 · 待交接');assert.equal(connected.state,'running');assert.equal(connected.connected,true);assert.equal(connected.productionReady,false);assert.match(connected.detail,/生产推送待就绪，保留 HTTP 补偿/);assert.match(connected.detail,/私信待核验，互动待核验/)
  assert.equal(c('receiving',{connection:'receiving',identity:'verified',productionConnected:true}).state,'ok');assert.match(c('receiving',{connection:'receiving',identity:'verified',productionConnected:true}).detail,/官方事件监听未确认/)
  const blocked=c('refused',{phase:'blocked',lastFrameAt:100,connection:'receiving',identity:'verified',productionConnected:true,observerAttached:true})
  assert.equal(blocked.state,'backoff');assert.match(blocked.detail,/不通过 HTTP 绕过/)
  const failed=c('error',{phase:'http',lastFrameAt:100,connection:'not-observed'})
  assert.equal(failed.state,'failed');assert.equal(failed.lastAt,100);assert.match(failed.detail,/HTTP 仅在/)
  assert.equal(c('not-configured',{phase:'http',connection:'not-observed'}).state,'disabled')
  assert.equal(systemHealthSnapshot().channels.find(x=>x.id==='websocket-receive').statusLabel,'状态不可读')
})

test('top health reflects the observed socket without claiming a scheduler adapter was consumed',()=>{
  const c=systemHealthSnapshot({browserReceive:{phase:'receive-starting',diagnostics:{identity:'verified',connection:'receiving',phase:'http',observerAttached:true,productionConnected:false,dmBaseline:false,socialBaseline:false,receivedFrames:6}},scheduler:{running:true,notificationTransport:{dm:'http',social:'http',adapterConfigured:false,observedAt:0}}}).channels.find(x=>x.id==='websocket-receive');
  assert.equal(c.statusLabel,'已连接 · 待交接');assert.equal(c.state,'running');assert.equal(c.productionReady,false);assert.equal(c.receivedFrames,6);assert.match(c.detail,/调度器尚未观察到生产适配器/);
});

test('production health chip helper keeps selected detail open until explicit dismissal',()=>{
 const js=readFileSync(new URL('../lib/management-console.js',import.meta.url),'utf8');
 const start=js.indexOf('  let activeHealthBubble=null;'),end=js.indexOf('  const loadSystemHealth=async',start);assert.ok(start>=0&&end>start);
 const element=(tag,text='',className='')=>({tag,text,className,children:[],attributes:{},dataset:{},style:{},events:{},offsetWidth:220,offsetHeight:60,
  append(...rows){for(const row of rows){row.parentElement=this;this.children.push(row)}},setAttribute(k,v){this.attributes[k]=v},addEventListener(k,v){this.events[k]=v},
  contains(target){return this===target||this.children.some(x=>x.contains(target))},getBoundingClientRect(){return {left:280,top:100,bottom:130}},focus(){this.focused=true}});
 const document=element('document'),window={...element('window'),innerWidth:400,innerHeight:300},channels=element('div');
 const ctx={document,window,node:element,channels};vm.createContext(ctx);
 vm.runInContext(js.slice(start,end)+`\naddHealthChip(channels,{id:'websocket-receive',label:'WebSocket 实时接收',state:'ok'},'已连接','生产推送仍待就绪');addHealthChip(channels,{id:'dm',label:'私信接收',state:'unknown'},'待观察','详情');`,ctx);
 const [a,b]=channels.children,[chip,bubble]=a.children,[other,otherBubble]=b.children;
 assert.equal(chip.tag,'button');assert.equal(chip.children.length,2);assert.equal(bubble.hidden,true);chip.events.click();assert.equal(bubble.hidden,false);assert.equal(chip.attributes['aria-expanded'],'true');assert.equal(bubble.style.left,'172px');
 assert.equal(a.events.pointerleave,undefined);assert.equal(a.events.focusout,undefined);assert.equal(bubble.hidden,false);window.events.scroll();assert.equal(bubble.hidden,false);other.events.click();assert.equal(bubble.hidden,true);assert.equal(otherBubble.hidden,false);
 b.events.keydown({key:'Escape',stopPropagation(){}});assert.equal(otherBubble.hidden,true);assert.equal(other.focused,true);
 other.events.click();document.events.pointerdown({target:channels});assert.equal(otherBubble.hidden,true);
});

test('top receive popup exposes existing sanitized startup and QR failure categories without raw diagnostics',()=>{
 for(const [reason,label] of [['profile-lock-or-already-exists','资料仍被锁定'],['browser-document-reset-failed','页面重置失败'],['browser-login-reset-failed','登录状态清理失败'],['browser-command-timeout','控制命令超时'],['qr-unavailable','未取得官方登录二维码']]){
  const c=systemHealthSnapshot({browserReceive:{phase:'error',diagnostics:{identity:'unverified',connection:'not-observed',phase:'http',reason},browserDiagnostic:'system-libraries-missing',raw:'PRIVATE_COOKIE'}}).channels.find(x=>x.id==='websocket-receive')
  assert.equal(c.state,'failed');assert.ok(c.detail.includes(label));assert.match(c.detail,/缺少系统运行库/);assert.doesNotMatch(JSON.stringify(c),/PRIVATE_COOKIE/)
 }
})

test('health reports HTTP-assisted baseline distinctly from browser response',()=>{
 const d={identity:'verified',connection:'receiving',phase:'push',observerAttached:true,productionConnected:true,dmBaseline:false,dmBaselineSource:'http-assisted',socialBaseline:true}
 const c=systemHealthSnapshot({browserReceive:{phase:'receiving',diagnostics:d}}).channels.find(x=>x.id==='websocket-receive');assert.match(c.detail,/私信就绪（本次连接 HTTP 核验 \+ 官方通知提示）/);assert.equal(c.productionReady,true)
 const waiting=systemHealthSnapshot({browserReceive:{phase:'receive-starting',diagnostics:{...d,phase:'http',productionConnected:false,dmBaselineSource:null,dmBaselineWait:'waiting-http-baseline'}}}).channels.find(x=>x.id==='websocket-receive');assert.match(waiting.detail,/私信待现有 HTTP 计数核验/);assert.equal(waiting.productionReady,false)
})


test('health projects independent assisted social proof without claiming browser counters',()=>{
 const d={identity:'verified',connection:'receiving',phase:'push',observerAttached:true,productionConnected:true,dmBaseline:true,socialBaseline:false,socialBaselineSource:'http-assisted'}
 const c=systemHealthSnapshot({browserReceive:{phase:'receiving',diagnostics:d}}).channels.find(x=>x.id==='websocket-receive');assert.match(c.detail,/互动就绪（本次连接 HTTP 核验 \+ 官方通知提示）/);assert.equal(c.productionReady,true)
 const w=systemHealthSnapshot({browserReceive:{phase:'receive-starting',diagnostics:{...d,phase:'http',productionConnected:false,socialBaselineSource:null,socialBaselineWait:'waiting-http-baseline'}}}).channels.find(x=>x.id==='websocket-receive');assert.match(w.detail,/互动待现有 HTTP 计数核验/);assert.equal(w.productionReady,false)
})

test('paused replies, current push and historical notification failures are separate health facts',()=>{
 const now=1800000000000,row={enabled:true,lastResult:'error',lastFinishedAt:now-5000},scheduler={running:true,repliesPaused:true,notificationTransport:{dm:'http',social:'push',observedAt:now},checks:{dm:{enabled:true,lastResult:'completed',lastFinishedAt:now},replies:row,mentions:row}}
 const h=systemHealthSnapshot({now,scheduler}),c=id=>h.channels.find(x=>x.id===id)
 assert.equal(c('replies').label,'评论通知接收');assert.equal(c('mentions').label,'@ 通知接收');assert.equal(c('replies').state,'ok');assert.equal(c('mentions').statusLabel,'实时接收');assert.equal(c('interaction-replies').statusLabel,'已暂停');assert.match(c('replies').detail,/不代表回复送达/)
 const actual=systemHealthSnapshot({now,scheduler:{...scheduler,notificationTransport:{dm:'http',social:'http'}}});assert.equal(actual.channels.find(x=>x.id==='replies').statusLabel,'上次计数失败')
 const off=systemHealthSnapshot({now,masterEnabled:false,scheduler:{...scheduler,running:false},vision:{configured:true,ok:false,at:now},planner:{running:false,modelRetryAt:now+10000},lifeExpected:true});assert.ok(off.channels.every(x=>x.state==='disabled'));assert.equal(off.issues.length,0)
 const waiting=systemHealthSnapshot({now,scheduler:{...scheduler,notificationTransport:{dm:'blocked',social:'blocked',recoveryPending:true}},browserReceive:{profileSaved:true,autoReceivePending:true,diagnostics:{phase:'http',connection:'not-observed'}}});assert.equal(waiting.channels.find(x=>x.id==='dm').statusLabel,'等待实时恢复');assert.ok(waiting.issues.some(x=>x.id==='receive'))
 const stopped=systemHealthSnapshot({now,browserReceive:{profileSaved:true,phase:'saved-unverified',diagnostics:{phase:'http',connection:'not-observed'}}});assert.ok(!stopped.issues.some(x=>x.id==='receive'))
})

test('HTTP fallback health distinguishes hourly retry, fresh connectivity evidence and protected refusal',()=>{
 const d={identity:'unverified',connection:'not-observed',phase:'http',reason:'browser-command-timeout',retryState:'waiting-http-evidence',retryAt:1800003600000};const browser={phase:'error',profileSaved:true,diagnostics:d};const get=browserReceive=>systemHealthSnapshot({browserReceive,now:1800000000000}).channels.find(x=>x.id==='websocket-receive');
 const waiting=get(browser);assert.match(waiting.statusLabel,/待恢复/);assert.match(waiting.detail,/等待网络可用证据/);assert.match(waiting.detail,/下次检查/);assert.equal(waiting.productionReady,false);
 const hourly=get({...browser,diagnostics:{...d,retryState:'hourly-wait'}});assert.match(hourly.detail,/每小时实时恢复/);
 const blocked=get({...browser,phase:'refused',diagnostics:{...d,phase:'blocked'}});assert.doesNotMatch(blocked.detail,/下次检查/);assert.match(blocked.detail,/不通过 HTTP 绕过/);
})
