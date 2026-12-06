import test from 'node:test'
import assert from 'node:assert/strict'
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
  assert.equal(c('receive-starting',{connection:'receiving',identity:'verified'},{busy:true}).statusLabel,'已收帧 · 待生产接线')
  assert.notEqual(c('receiving',{connection:'receiving',identity:'verified',productionConnected:true}).state,'ok')
  const blocked=c('refused',{phase:'blocked',lastFrameAt:100,connection:'receiving',identity:'verified',productionConnected:true,observerAttached:true})
  assert.equal(blocked.state,'backoff');assert.match(blocked.detail,/不通过 HTTP 绕过/)
  const failed=c('error',{phase:'http',lastFrameAt:100,connection:'not-observed'})
  assert.equal(failed.state,'failed');assert.equal(failed.lastAt,100);assert.match(failed.detail,/HTTP 仅在/)
  assert.equal(c('not-configured',{phase:'http',connection:'not-observed'}).state,'disabled')
  assert.equal(systemHealthSnapshot().channels.find(x=>x.id==='websocket-receive').statusLabel,'状态不可读')
})
