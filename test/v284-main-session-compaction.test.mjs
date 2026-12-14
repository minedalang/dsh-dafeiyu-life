import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createMainSessionCompactor,resolveMainSessionCompactionServices,mainSessionCompactThreshold} from '../lib/main-session-compaction.mjs'
import {boundedJson} from '../lib/context-budget.mjs'
const fixture=()=>{
 const p={id:'session-a',allowed:true},a={id:'session-a',status:'idle',session:{seq:1}},b={id:'session-b',status:'idle',session:{seq:1}}
 let active=a,tokens=99999,clock=1_000_000,measurementCalls=0,compactCalls=0,measureOverride,compactOverride,signal
 const services={tokenMeter:{measure(s){measurementCalls++;return measureOverride?measureOverride(s):{totalTokens:tokens}}},compaction:{async compactNow(agent,s){compactCalls++;signal=s;assert.equal(agent,active);if(compactOverride)return compactOverride(agent,s);agent.session.seq++;tokens=29000;return {summary:'native'}}}}
 const c=createMainSessionCompactor({getPolicy:()=>p,getAgent:()=>active,getServices:()=>services,now:()=>clock})
 return {p,a,b,c,services,get counts(){return [measurementCalls,compactCalls]},get signal(){return signal},set active(v){active=v},set tokens(v){tokens=v},set measure(v){measureOverride=v},set compact(v){compactOverride=v},advance(){clock+=300001}}
}
test('default 100k, one native idle compaction, actual readback and unchanged revision dedupe',async()=>{
 const f=fixture();assert.equal(f.c.status().threshold,100000);await f.c.check();assert.equal(f.c.status().phase,'below-threshold');assert.deepEqual(f.counts,[1,0]);await f.c.check();assert.deepEqual(f.counts,[1,0]);
 f.tokens=100000;f.a.session.seq++;await f.c.check();assert.equal(f.c.status().phase,'settled');assert.equal(f.c.status().tokens,29000);assert.deepEqual(f.counts,[3,1]);await f.c.check();assert.deepEqual(f.counts,[3,1]);
 f.a.status='running';await f.c.check();assert.equal(f.c.status().phase,'busy');f.a.status='idle';await f.c.check();assert.equal(f.c.status().phase,'settled')
})
test('disable, follow host, unbound, maintenance, wrong agent, busy, offline: no native call',async()=>{
 const f=fixture();f.tokens=400000;f.p.enabled=false;await f.c.check();assert.equal(f.c.status().phase,'host-default');f.p.enabled=true;f.p.threshold=0;await f.c.check();f.p.threshold=64000;f.p.allowed=false;await f.c.check();assert.equal(f.c.status().phase,'paused');f.p.allowed=true;f.p.id='';await f.c.check();assert.equal(f.c.status().phase,'unbound');f.p.id='a';f.active=f.b;await f.c.check();assert.equal(f.c.status().phase,'offline');f.active=f.a;f.a.status='running';await f.c.check();assert.equal(f.c.status().phase,'busy');assert.deepEqual(f.counts,[0,0]);assert.equal(mainSessionCompactThreshold('100000'),100000)
})
test('rebind or new history during measurement cannot dispatch obsolete native work',async()=>{
 const f=fixture();let release;f.measure=()=>new Promise(r=>{release=r});const pending=f.c.check();f.p.id='b';f.active=f.b;release({totalTokens:400000});await pending;assert.deepEqual(f.counts,[1,0]);assert.equal(f.c.status().tokens,null)
 const g=fixture();let done;g.measure=()=>new Promise(r=>{done=r});const check=g.c.check();g.a.session.seq++;done({totalTokens:400000});await check;assert.deepEqual(g.counts,[1,0])
})
test('native failure and no-range are not success; cooldown limits attempts on newer revisions',async()=>{
 const f=fixture();f.tokens=400000;f.compact=()=>{throw Error('native rejection')};await f.c.check();assert.equal(f.c.status().phase,'failed');f.a.session.seq++;await f.c.check();assert.equal(f.c.status().phase,'cooldown');assert.equal(f.counts[1],1);f.advance();f.compact=()=>null;await f.c.check();assert.equal(f.c.status().phase,'no-progress');assert.equal(f.counts[1],1);f.tokens=400001;f.a.session.seq++;await f.c.check();assert.equal(f.c.status().phase,'no-range');assert.equal(f.counts[1],2);await f.c.check();assert.equal(f.counts[1],2)
})
test('stop aborts native maintenance and overlapping ticks never dispatch twice',async()=>{
 const f=fixture();f.tokens=100000;let release;f.compact=()=>new Promise(r=>{release=r});const work=f.c.check();await Promise.resolve();await f.c.check();assert.equal(f.counts[1],1);f.c.stop();assert.equal(f.signal.aborted,true);release(null);await work;await f.c.check();assert.equal(f.counts[1],1)
})
test('only target preset native service is used; missing/older host degrades safely',()=>{
 const native={compactNow(){}},meter={measure(){}},agent={ctx:{get:k=>k==='tokenMeter'?meter:undefined}},root={get:k=>k==='agentPresets'?{serviceFor:(a,n)=>{assert.equal(a,agent);assert.equal(n,'compaction');return native}}:undefined};assert.deepEqual(resolveMainSessionCompactionServices(root,agent),{compaction:native,tokenMeter:meter});assert.deepEqual(resolveMainSessionCompactionServices({get:k=>k==='agentPresets'?{serviceFor:()=>undefined}:native},agent),{compaction:null,tokenMeter:meter});assert.deepEqual(resolveMainSessionCompactionServices({get:k=>k==='agentPresets'?{serviceFor(){throw Error('unsupported preset')}}:native},agent),{compaction:null,tokenMeter:meter});assert.deepEqual(resolveMainSessionCompactionServices({get(){throw Error('unsupported')}},{}),{compaction:null,tokenMeter:null});assert.deepEqual(resolveMainSessionCompactionServices({get:k=>k==='compaction'?native:meter},{}),{compaction:native,tokenMeter:meter})
})
test('meter-only host reports real tokens, then recovers native compaction on the same history',async()=>{
 const f=fixture(),native=f.services.compaction;f.services.compaction=null;f.tokens=150000
 await f.c.check();assert.equal(f.c.status().phase,'unavailable');assert.equal(f.c.status().tokens,150000);assert.equal(f.c.status().meterAvailable,true);assert.equal(f.c.status().compactionAvailable,false);assert.equal(f.c.status().lastAttemptAt,null)
 await f.c.check();assert.deepEqual(f.counts,[1,0]);f.services.compaction=native;await f.c.check();assert.equal(f.c.status().phase,'settled');assert.equal(f.c.status().tokens,29000);assert.equal(f.c.status().compactionAvailable,true);assert.deepEqual(f.counts,[3,1])
})
test('meter-only readback remains available during cooldown without duplicating a settled native attempt',async()=>{
 const f=fixture(),native=f.services.compaction;f.tokens=150000;await f.c.check();const attempted=f.c.status().lastAttemptAt
 f.services.compaction=null;await f.c.check();assert.equal(f.c.status().phase,'unavailable');assert.equal(f.c.status().tokens,29000)
 f.advance();f.services.compaction=native;await f.c.check();assert.deepEqual(f.counts,[2,1]);assert.equal(f.c.status().phase,'settled')
 const g=fixture(),gNative=g.services.compaction;g.tokens=150000;await g.c.check();const at=g.c.status().lastAttemptAt
 g.services.compaction=null;g.a.session.seq++;g.tokens=155000;await g.c.check();assert.equal(g.c.status().tokens,155000);assert.equal(g.c.status().lastAttemptAt,at);assert.deepEqual(g.counts,[3,1])
 g.services.compaction=gNative;await g.c.check();assert.equal(g.c.status().phase,'cooldown');assert.deepEqual(g.counts,[3,1]);assert.equal(attempted,at)
})
test('meter-only measurement failure is not a native compression attempt',async()=>{
 const f=fixture();f.services.compaction=null;f.measure=()=>{throw Error('meter failure')};await f.c.check();assert.equal(f.c.status().phase,'unavailable');assert.equal(f.c.status().tokens,null);assert.equal(f.c.status().lastAttemptAt,null);assert.deepEqual(f.counts,[1,0])
})
test('native compaction without metering does not execute; restored metering resumes safely',async()=>{
 const f=fixture(),meter=f.services.tokenMeter;f.services.tokenMeter=null;f.tokens=150000;await f.c.check();assert.equal(f.c.status().phase,'unavailable');assert.equal(f.c.status().tokens,null);assert.equal(f.c.status().meterAvailable,false);assert.equal(f.c.status().compactionAvailable,true);assert.deepEqual(f.counts,[0,0])
 f.services.tokenMeter=meter;await f.c.check();assert.equal(f.c.status().phase,'settled');assert.deepEqual(f.counts,[2,1])
})
test('root strings and fallback JSON are bounded, parseable and retain original size on fallback',()=>{
 const text='头'.repeat(1000)+'尾'.repeat(1000);const raw=boundedJson(text,128);assert.ok(raw.length<=128);assert.match(JSON.parse(raw),/头.*尾/);const v={id:'a'.repeat(2000)};const big=boundedJson(v,120);assert.equal(JSON.parse(big).originalChars,JSON.stringify(v).length);const small=boundedJson(v,64);assert.ok(small.length<=64);assert.equal(JSON.parse(small).contextUnavailable,'exceeded-safe-prompt-budget')
})
test('production bridge, saved config and protected status projection are connected',()=>{
 const index=readFileSync(new URL('../index.js',import.meta.url),'utf8'),bridge=readFileSync(new URL('../lib/main-session-bridge.mjs',import.meta.url),'utf8'),ui=readFileSync(new URL('../lib/management-console.js',import.meta.url),'utf8');assert.match(index,/mainSessionAutoCompactTokens: z\.number\(\)\.default\(100000\)/);assert.match(index,/onMaintenanceTick:\(\)=>\{if\(!instanceWork\.isClosed\(\)\)void instanceWork\.run\(\(\)=>mainSessionCompactor\.check\(\),'会话压缩检查'\)\}/);assert.match(index,/compaction:mainSessionCompactor\.status\(\)/);assert.match(index,/mainSessionCompactor\.stop\(\); mainSessionBridge\.stop\(\)/);assert.match(bridge,/if\(!timer\|\|work\.isClosed\(\)\)return;onMaintenanceTick\?\.\(\)/);assert.match(ui,/r\.config\?\.mainSessionAutoCompactTokens!==tokens/)
})

test('missing scoped history interface retains read-only protection',async()=>{
 const f=fixture();f.tokens=400000;f.p.memorySettlementRequired=true
 assert.equal(f.c.status().phase,'memory-unsettled');await f.c.check();assert.deepEqual(f.counts,[1,0]);assert.equal(f.c.status().tokens,400000);assert.equal(f.c.status().lastAttemptAt,null)
 await f.c.check();assert.deepEqual(f.counts,[1,0])
 f.p.memorySettlementRequired=false;await f.c.check();assert.equal(f.c.status().phase,'settled');assert.equal(f.counts[1],1)
 f.p.memorySettlementRequired=true;assert.equal(f.c.status().phase,'memory-unsettled');await f.c.check();assert.equal(f.counts[1],1)
})
test('history capability loss during async metering blocks dispatch without consuming a native attempt',async()=>{
 const f=fixture();let done;f.measure=()=>new Promise(r=>{done=r});const work=f.c.check();f.p.memorySettlementRequired=true;done({totalTokens:400000});await work
 assert.deepEqual(f.counts,[1,0]);assert.equal(f.c.status().phase,'memory-unsettled');assert.equal(f.c.status().lastAttemptAt,null)
 f.p.memorySettlementRequired=false;f.measure=()=>({totalTokens:400000});await f.c.check();assert.equal(f.counts[1],1)
})
test('production gate uses effective automatic memory, scoped host history and active transaction instead of blanket block',()=>{
 const index=readFileSync(new URL('../index.js',import.meta.url),'utf8'),ui=readFileSync(new URL('../lib/management-console.js',import.meta.url),'utf8');assert.match(index,/const automatic=cfg\.mainSessionMemoryEnabled!==false&&cfg\.mainSessionMemorySemanticEnabled!==false&&caps\?\.automaticMemory===true/);assert.match(index,/!historyAvailable,mainSessionExperienceConsumer\?\.active\(\)===true/);assert.match(index,/canStart:\(\)=>!mainSessionCompactor\.nativeActive\(\)/);assert.match(ui,/'memory-unsettled':'[^']*DSH 自身策略不变'/)
})


test('unsettled memory metering is read-only, revision-scoped and not an attempted compaction',async()=>{
 const f=fixture();f.p.memorySettlementRequired=true;f.tokens=236597;await f.c.check();assert.equal(f.c.status().tokens,236597);assert.deepEqual(f.counts,[1,0]);await f.c.check();assert.deepEqual(f.counts,[1,0]);
 f.a.session.seq++;assert.equal(f.c.status().tokens,null);let release;f.measure=()=>new Promise(r=>{release=r});const pending=f.c.check();f.p.id='b';f.active=f.b;release({totalTokens:400000});await pending;assert.equal(f.c.status().tokens,null);assert.equal(f.c.status().lastAttemptAt,null);assert.deepEqual(f.counts,[2,0]);
 f.measure=()=>{throw Error('meter unavailable')};await f.c.check();assert.equal(f.c.status().phase,'memory-unsettled');assert.equal(f.c.status().tokens,null);assert.equal(f.c.status().lastAttemptAt,null);await f.c.check();assert.deepEqual(f.counts,[3,0]);
 f.p.allowed=false;await f.c.check();assert.equal(f.c.status().phase,'paused');assert.deepEqual(f.counts,[3,0]);
})


test('replacement of Session object under same Agent and seq invalidates protected metering',async()=>{
 const f=fixture();f.p.memorySettlementRequired=true;f.tokens=239886;await f.c.check();assert.equal(f.c.status().tokens,239886)
 f.a.session={seq:f.a.session.seq};assert.equal(f.c.status().tokens,null);f.tokens=310000;await f.c.check();assert.equal(f.c.status().tokens,310000)
 f.a.session.seq++;let release;f.measure=()=>new Promise(r=>{release=r});const pending=f.c.check();f.a.session={seq:f.a.session.seq};release({totalTokens:410000});await pending;assert.equal(f.c.status().tokens,null);assert.deepEqual(f.counts,[3,0]);assert.equal(f.c.status().lastAttemptAt,null)
})
test('replacement of Session object during ordinary measurement cannot compact the new object',async()=>{
 const f=fixture();let release;f.measure=()=>new Promise(r=>{release=r});const pending=f.c.check();f.a.session={seq:f.a.session.seq};release({totalTokens:410000});await pending;assert.equal(f.c.status().tokens,null);assert.deepEqual(f.counts,[1,0])
})


test('meter-only rejection after Session replacement is not attributed to the new Session',async()=>{
 const f=fixture();f.services.compaction=null;let reject;f.measure=()=>new Promise((_,r)=>{reject=r});const pending=f.c.check();f.a.session={seq:f.a.session.seq};reject(Error('old meter failed'));await pending;assert.equal(f.c.status().phase,'waiting');assert.equal(f.c.status().tokens,null);assert.deepEqual(f.counts,[1,0]);assert.equal(f.c.status().lastAttemptAt,null)
})


test('active memory transaction delays native maintenance; later tick succeeds without turning memory off',async()=>{
 const f=fixture();f.tokens=240431;f.p.memoryBusy=true;await f.c.check();assert.equal(f.c.status().phase,'memory-busy');assert.deepEqual(f.counts,[0,0]);f.p.memoryBusy=false;await f.c.check();assert.equal(f.c.status().phase,'settled');assert.equal(f.c.status().tokens,29000);assert.deepEqual(f.counts,[2,1]);assert.equal(f.c.nativeActive(),false)
 const g=fixture();let resolve;g.measure=()=>new Promise(r=>{resolve=r});const pending=g.c.check();g.p.memoryBusy=true;resolve({totalTokens:240431});await pending;assert.equal(g.counts[1],0);g.p.memoryBusy=false;g.measure=undefined;g.tokens=240431;await g.c.check();assert.equal(g.counts[1],1)
})
test('native success without measured reduction does not form a log-only revision compaction loop',async()=>{
 const f=fixture();f.tokens=240431;f.compact=(a)=>{a.session.seq+=4;return {summary:'fixture'}};await f.c.check();assert.equal(f.c.status().phase,'no-progress');assert.equal(f.counts[1],1);for(let i=0;i<3;i++){f.advance();f.a.session.seq++;await f.c.check();assert.equal(f.counts[1],1)}f.tokens=250000;f.a.session.seq++;f.advance();f.compact=undefined;await f.c.check();assert.equal(f.c.status().phase,'settled');assert.equal(f.counts[1],2)
})

test('automatic memory requires positive bound raw history proof before native compression',async()=>{
 const f=fixture();f.tokens=150000;f.p.historyRequired=true;let proved=false;f.services.verifyHistory=async(s,signal)=>{assert.equal(s,f.a.session);assert.equal(signal.aborted,false);return proved};await f.c.check();assert.equal(f.c.status().phase,'memory-unsettled');assert.equal(f.counts[1],0);proved=true;f.advance();await f.c.check();assert.equal(f.c.status().phase,'settled');assert.equal(f.counts[1],1);assert.equal(f.c.status().tokens,29000)
})

test('same Session but changed account/integration scope cannot reuse old protected meter',async()=>{
 const f=fixture();f.p.scope='first';f.p.memorySettlementRequired=true;f.tokens=240000;await f.c.check();assert.equal(f.c.status().tokens,240000)
 f.p.scope='second';assert.equal(f.c.status().tokens,null);f.tokens=310000;await f.c.check();assert.equal(f.c.status().tokens,310000);assert.deepEqual(f.counts,[2,0])
 f.p.scope='third';let resolve;f.measure=()=>new Promise(r=>resolve=r);const work=f.c.check();f.p.scope='fourth';resolve({totalTokens:410000});await work;assert.equal(f.c.status().tokens,null);assert.deepEqual(f.counts,[3,0])
})
test('scope change after native dispatch or readback never labels new scope settled or failed',async()=>{
 for(const stage of ['dispatch','readback','failure']){
  const f=fixture();f.p.scope='first';f.tokens=400000;let release,reads=0
  if(stage==='readback'){f.measure=()=>++reads===1?{totalTokens:400000}:new Promise(r=>release=r)}
  else f.compact=()=>new Promise((r,j)=>release=stage==='failure'?j:r)
  const pending=f.c.check();for(let i=0;i<10&&!release;i++)await Promise.resolve();assert.equal(typeof release,'function');assert.equal(f.counts[1],1)
  f.p.scope='second';assert.equal(f.c.status().phase,'waiting');assert.equal(f.c.status().tokens,null)
  release(stage==='failure'?Error('native failure'):stage==='readback'?{totalTokens:29000}:{summary:'old scope'});await pending
  assert.equal(f.c.status().phase,'waiting');assert.equal(f.c.status().tokens,null);assert.equal(f.c.status().lastAttemptAt,null);assert.equal(f.c.nativeActive(),false)
 }
})
