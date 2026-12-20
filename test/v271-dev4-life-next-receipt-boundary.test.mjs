import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,readFileSync,writeFileSync,mkdirSync,symlinkSync,existsSync,fsyncSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {spawnSync} from 'node:child_process'
import {join} from 'node:path'
import {createColdSnapshot} from '../lib/cold-state-snapshot.mjs'
import {createLifeOpportunities} from '../lib/life-opportunities.mjs'
import {withLifeOpportunityLedgerLock,recoverPlannerLockOffline} from '../lib/life-planner-atomic.mjs'
import {createLifeAgentEvents} from '../lib/life-agent-events.mjs'
import {createAutonomousPlanner} from '../lib/autonomous-planner.mjs'
import {discussionAccountTag} from '../lib/video-discussion-diagnostics.mjs'

const T=Date.parse('2026-11-06T14:00:00Z')
const credential={dedeuserid:'13910842',sessdata:'secret-should-not-leak'}
const ACCOUNT=discussionAccountTag(credential)
const BV='BV1abcde1234'
const makeHome=async work=>{const dir=mkdtempSync(join(tmpdir(),'life-receipt-'));try{return await work(dir)}finally{rmSync(dir,{recursive:true,force:true})}}
const evidence=()=>[{source:'interest-milestone',topic:'电子音乐',stage:'growing',bvid:BV,at:new Date(T-60_000).toISOString(),evidenceCount:4,evidenceDays:3}]
const opportunities=(dir,clock,creds=()=>credential)=>createLifeOpportunities({stateDir:dir,getCredential:creds,getInterestEvidence:evidence,now:()=>clock.value})
const cfg={masterEnabled:true,autonomousPlannerEnabled:true,lifeAgentMode:'active',autonomousPlannerDailyLimit:8,
  autonomousPlannerMinutes:5,autonomousPlannerStartHour:0,autonomousPlannerEndHour:24}
function life(dir,clock,{model=async()=>'{"action":"skip"}',skills=()=>[{id:'mocksite.video-explore',risk:'read'}],launch=()=>({started:false}),account=()=>ACCOUNT}={}){
  const events=createLifeAgentEvents({stateDir:dir,getAccountTag:account,now:()=>clock.value})
  const planner=createAutonomousPlanner({dataDir:dir,now:()=>clock.value,getConfig:()=>cfg,getLifeAccountTag:account,
    getTodos:()=>[],getLifeEvents:()=>events.peek(),getLifeEventStatus:()=>events.status(),
    settleLifeEvents:(ids,reason)=>events.settle(ids,reason),recordLifeDecision:x=>events.recordDecision(x),
    getLifeCapabilities:skills,runLifeCapability:launch,recordVideoStart:()=>events.recordVideoStart(),
    invokeModel:model,executeRead:async()=>({ok:false}),updateTodo:async()=>({ok:false}),reflect:async()=>({ok:false})})
  return {events,planner}
}

test('life-opportunities ledger is atomic; collision never pretends a user defer or verified read',()=>makeHome(dir=>{
  const clock={value:T},store=opportunities(dir,clock),id=store.list()[0].id
  const lock=withLifeOpportunityLedgerLock(dir,()=>{
    const result=store.decide(id,'inspect',{result:'verified-metadata',title:'真实标题'})
    assert.deepEqual(result,{ok:false,error:'life-opportunities-ledger-busy'})
    assert.equal(existsSync(join(dir,'life-opportunities',ACCOUNT+'.json')),false)
    return {ok:true}
  })
  assert.equal(lock.ok,true)
  assert.equal(store.decide(id,'inspect',{result:'verified-metadata',title:'真实标题'}).ok,true)
  assert.equal(store.recentReads()[0].title,'真实标题')
  assert.equal(existsSync(join(dir,'life-opportunities-ledger.lock')),false)
  assert.equal(readFileSync(join(dir,'life-opportunities',ACCOUNT+'.json'),'utf8').includes(credential.sessdata),false)
}))

test('two account sources remain isolated with original v1 schemas and independent decisions',()=>makeHome(dir=>{
  const clock={value:T},alt={dedeuserid:'9281505',sessdata:'other-session-secret'}
  const a=opportunities(dir,clock),b=opportunities(dir,clock,()=>alt)
  const id=a.list()[0].id
  assert.equal(a.decide(id,'dismiss').ok,true)
  assert.equal(a.list().length,0)
  assert.equal(b.list().length,1)
  assert.equal(b.decide(id,'inspect',{result:'verified-metadata',title:'公开标题'}).ok,true)
  assert.equal(a.recentReads().length,0)
  assert.equal(b.recentReads().length,1)
  assert.equal(JSON.parse(readFileSync(join(dir,'life-opportunities',ACCOUNT+'.json'),'utf8')).version,1)
}))

test('unsafe opportunity directory symlink is rejected without reading or overwriting another location',()=>makeHome(dir=>{
  const clock={value:T},target=join(dir,'other'),folder=join(dir,'life-opportunities')
  const id=opportunities(dir,clock).list()[0].id
  mkdirSync(target)
  const sentinel=join(target,ACCOUNT+'.json')
  writeFileSync(sentinel,JSON.stringify({version:1,decisions:[{secret:'outside'}],intentions:[]}))
  try{symlinkSync(target,folder,'dir')}catch(e){if(['EPERM','EACCES'].includes(e.code))return;throw e}
  const store=opportunities(dir,clock)
  assert.throws(()=>store.list(),/生活契机目录不安全/)
  assert.throws(()=>store.decide(id,'skip'),/生活契机目录不安全/)
  assert.match(readFileSync(sentinel,'utf8'),/outside/)
}))

test('unknown opportunity writer residue is not released automatically and requires explicit offline recovery',()=>makeHome(dir=>{
  const folder=join(dir,'life-opportunities-ledger.lock');mkdirSync(folder)
  writeFileSync(join(folder,'owner.json'),JSON.stringify({version:1,kind:'life-opportunities-ledger.lock',
    token:'123e4567-e89b-12d3-a456-426614174000',pid:2147483640,at:T}))
  const store=opportunities(dir,{value:T})
  assert.equal(store.decide(store.list()[0].id,'defer').error,'life-opportunities-ledger-busy')
  assert.equal(recoverPlannerLockOffline(dir,'life-opportunities-ledger.lock').ok,false)
  assert.equal(recoverPlannerLockOffline(dir,'life-opportunities-ledger.lock',{confirmedAllStopped:true}).removed,true)
  assert.equal(store.decide(store.list()[0].id,'defer').ok,true)
}))

test('model returned a valid decision but preflight failed: event retries, no tool side effect',()=>makeHome(async dir=>{
  const clock={value:T};let checks=0,launched=0
  const x=life(dir,clock,{model:async()=>JSON.stringify({action:'use_capability',capability:'mocksite.video-explore'}),
    skills:()=>{checks++;if(checks>=2)throw Error('capability registry failed');return [{id:'mocksite.video-explore'}]},
    launch:()=>{launched++;return {started:true}}})
  x.events.offer({kind:'manual-wake',platform:'life',sourceKey:'ask-one'})
  const r=await x.planner.tick({force:true})
  assert.equal(r.ok,false);assert.equal(r.diagnosticCode,'action-preflight-error')
  assert.equal(launched,0)
  const row=x.events.status().recent.find(e=>e.kind==='manual-wake')
  assert.equal(row.state,'retryable');assert.equal(row.result,'preflight-check-failed');assert.equal(row.retryAt,T+5*60_000)
  assert.equal(x.events.peek().length,0)
  assert.equal(x.events.status().needsReview,0)
}))

test('unknown outcome after a capability adapter was entered freezes source; no implicit re-execution',()=>makeHome(async dir=>{
  const clock={value:T};let launched=0
  const x=life(dir,clock,{model:async()=>JSON.stringify({action:'use_capability',capability:'mocksite.video-explore'}),
    launch:()=>{launched++;throw Error('outcome cannot be established')}})
  const offered=x.events.offer({kind:'manual-wake',platform:'life',sourceKey:'unknown-outcome'})
  const r=await x.planner.tick({force:true})
  assert.equal(r.ok,false);assert.equal(r.diagnosticCode,'action-outcome-unknown')
  assert.equal(launched,1)
  const status=x.events.status()
  assert.equal(status.needsReview,1)
  assert.equal(status.recent.find(e=>e.kind==='manual-wake').state,'review')
  assert.equal(status.recent.find(e=>e.kind==='manual-wake').result,'action-outcome-unknown')
  assert.equal(x.events.peek().length,0)
  assert.equal(x.events.offer({kind:'manual-wake',platform:'life',sourceKey:'unknown-outcome'}).created,false)
  assert.equal(readFileSync(join(dir,'life-agent-events',ACCOUNT+'.json'),'utf8').includes('outcome cannot be established'),false)
  assert.equal(readFileSync(join(dir,'life-agent-events',ACCOUNT+'.json'),'utf8').includes('unknown-outcome'),false)
  assert.equal(offered.ok,true)
}))

test('a verified voluntary rest still closes the event and never becomes technical review',()=>makeHome(async dir=>{
  const clock={value:T},x=life(dir,clock)
  x.events.offer({kind:'dm-received',platform:'bilibili',sourceKey:'private-uid-123'})
  const result=await x.planner.tick({force:true})
  assert.equal(result.result,'voluntary-rest')
  assert.equal(x.events.status().considered,1)
  assert.equal(x.events.status().needsReview,0)
}))

test('account switch during an asynchronous model turn keeps original account event open',()=>makeHome(async dir=>{
  const clock={value:T};let active=ACCOUNT
  const x=life(dir,clock,{account:()=>active,model:async()=>{active='b'.repeat(16);return '{"action":"skip"}'}})
  x.events.offer({kind:'manual-wake',platform:'life',sourceKey:'first-account-only'})
  const result=await x.planner.tick({force:true})
  assert.equal(result.ok,false)
  active=ACCOUNT
  assert.equal(x.events.status().pending,1)
  assert.equal(x.events.status().needsReview,0)
}))

test('offline event review can close exactly one uncertain event but never requeue or claim a send',()=>makeHome(dir=>{
  const clock={value:T}
  const events=createLifeAgentEvents({stateDir:dir,getAccountTag:()=>ACCOUNT,now:()=>clock.value})
  const a=events.offer({kind:'manual-wake',platform:'life',sourceKey:'possible-in-flight'})
  const b=events.offer({kind:'dm-received',platform:'bilibili',sourceKey:'different-private-event'})
  events.settle([a.id],'execution-uncertain')
  assert.deepEqual(events.inspectReviewOffline().map(x=>x.id),[a.id])
  assert.equal(events.closeReviewOffline(a.id).reason,'explicit-shutdown-confirmation-required')
  assert.equal(events.closeReviewOffline(b.id,{confirmedAllStopped:true}).reason,'event-not-under-review')
  assert.equal(events.closeReviewOffline(a.id,{confirmedAllStopped:true}).closed,true)
  assert.equal(events.status().needsReview,0)
  assert.equal(events.status().pending,1)
  assert.equal(events.offer({kind:'manual-wake',platform:'life',sourceKey:'possible-in-flight'}).created,false)
  assert.equal(events.status().recent.find(e=>e.kind==='manual-wake').result,'review-closed-no-replay')
}))

test('offline review CLI is scoped, requires explicit shutdown to close and never makes platform requests',()=>makeHome(async dir=>{
  const {spawnSync}=await import('node:child_process')
  const {fileURLToPath}=await import('node:url')
  const tool=fileURLToPath(new URL('../tools/dev4-life-events-offline-review.mjs',import.meta.url))
  const events=createLifeAgentEvents({stateDir:dir,getAccountTag:()=>ACCOUNT,now:()=>T})
  const row=events.offer({kind:'dm-received',platform:'bilibili',sourceKey:'private-msg-do-not-output'})
  events.settle([row.id],'execution-uncertain')
  const run=(...args)=>spawnSync(process.execPath,[tool,'--data-dir',dir,'--account-tag',ACCOUNT,...args],{encoding:'utf8'})
  const inspected=run('--inspect')
  assert.equal(inspected.status,0)
  assert.deepEqual(JSON.parse(inspected.stdout).review.map(x=>x.id),[row.id])
  assert.equal(inspected.stdout.includes('private-msg-do-not-output'),false)
  assert.notEqual(run('--close',row.id).status,0)
  assert.equal(events.status().needsReview,1)
  assert.equal(JSON.parse(run('--close',row.id,'--confirm-all-stopped').stdout).ok,true)
  assert.equal(events.status().needsReview,0)
}))

test('symlinked life-events folder cannot be read as an authoritative source',()=>makeHome(dir=>{
  const target=join(dir,'target-events'),folder=join(dir,'life-agent-events')
  mkdirSync(target)
  writeFileSync(join(target,ACCOUNT+'.json'),JSON.stringify({version:1,events:[],videoStarts:[]}))
  try{symlinkSync(target,folder,'dir')}catch(e){if(['EPERM','EACCES'].includes(e.code))return;throw e}
  const events=createLifeAgentEvents({stateDir:dir,getAccountTag:()=>ACCOUNT,now:()=>T})
  assert.throws(()=>events.status(),/Life Agent event folder unsafe/)
  assert.throws(()=>events.inspectReviewOffline(),/Life Agent event folder unsafe/)
}))

test('an accepted read-only task with no success receipt is reported as failure, not a completed action',()=>makeHome(async dir=>{
  const id='123e4567-e89b-12d3-a456-426614174000',clock={value:T}
  let calls=0,defers=0
  const todo={id,type:'inspect_my_space',status:'open',title:'了解自己公开主页',source:'owner'}
  const planner=createAutonomousPlanner({dataDir:dir,now:()=>clock.value,getConfig:()=>cfg,getLifeAccountTag:()=>ACCOUNT,
    getTodos:()=>[todo],invokeModel:async()=>JSON.stringify({action:'execute_read',id}),
    executeRead:async()=>{calls++;return {ok:false,reason:'metadata-timeout'}},
    updateTodo:async()=>{defers++;return {ok:true}},reflect:async()=>({ok:false})})
  const result=await planner.tick({force:true,todosOnly:true})
  assert.equal(result.ok,false)
  assert.equal(result.result,'failed')
  assert.equal(result.diagnosticCode,'todo-read-failed')
  assert.equal(calls,1);assert.equal(defers,1)
  assert.equal(planner.status().runs,1)
  assert.equal(planner.status().lastResult,'execute_read / failed')
}))

test('long-running opportunity ledger recovers old oversized JSON and preserves continuation and verified receipt state',()=>makeHome(dir=>{
  const clock={value:T},store=opportunities(dir,clock),path=join(dir,'life-opportunities',ACCOUNT+'.json')
  const videos=Array.from({length:5},(_,i)=>({bvid:'BV'+String(i+1).padStart(10,'0'),title:'汉字画面'.repeat(21),picked:true}))
  for(let i=0;i<20;i++)assert.equal(store.beginHomeExploration(String(i+1).padStart(24,'0'),videos,ACCOUNT).ok,true)
  for(let i=0;i<256;i++)assert.equal(store.rememberVerifiedVideoVisual({ok:true,bvid:'BV'+String(i+100).padStart(10,'0'),depth:'standard',source:'low-resolution-preview',frameCount:12},ACCOUNT).ok,true)
  const original=JSON.parse(readFileSync(path,'utf8'))
  const legacy=JSON.stringify(original,null,2)+'\n'
  // Match the user's 96509-byte report if this fixture is smaller; whitespace
  // is legal legacy JSON. No real user data or fabricated platform calls.
  const text=legacy+' '.repeat(Math.max(0,96509-Buffer.byteLength(legacy)))
  writeFileSync(path,text)
  assert.ok(Buffer.byteLength(text)>96000)
  const reopened=opportunities(dir,clock)
  assert.equal(reopened.intentions({includeClosed:true,limit:20}).length,20)
  assert.equal(reopened.hasVerifiedVideoVisual('BV0000000355',ACCOUNT),true)
  assert.equal(readFileSync(path,'utf8'),text,'read-only recovery must not rewrite original')
  const cue=reopened.list()[0];assert.equal(reopened.decide(cue.id,'inspect',{result:'verified-metadata',title:'真实标题'}).ok,true)
  const after=JSON.parse(readFileSync(path,'utf8'))
  assert.deepEqual(after.intentions,original.intentions)
  assert.deepEqual(after.visualReads,original.visualReads)
  assert.ok(Buffer.byteLength(readFileSync(path))<1024*1024)
  for(let i=0;i<40;i++){
    clock.value+=86400_000
    const live=opportunities(dir,clock)
    assert.equal(live.beginHomeExploration(String(i+100).padStart(24,'0'),videos,ACCOUNT).ok,true)
    assert.ok(live.status().ok)
  }
  assert.equal(JSON.parse(readFileSync(path,'utf8')).intentions.length,20)
  const foreign=opportunities(dir,clock,()=>({dedeuserid:'98765',sessdata:'other'}))
  assert.deepEqual(foreign.intentions(),[])
}))

test('opportunity oversized or malformed originals fail safely and are not replaced',()=>makeHome(dir=>{
  const clock={value:T},store=opportunities(dir,clock),folder=join(dir,'life-opportunities'),path=join(folder,ACCOUNT+'.json')
  mkdirSync(folder,{recursive:true})
  for(const input of ['{invalid', ' '.repeat(1024*1024+1)]){
    writeFileSync(path,input)
    assert.throws(()=>store.list(),/JSON 损坏|超过安全容量/)
    assert.throws(()=>store.beginHomeExploration('f'.repeat(24),[{bvid:BV,title:'可信标题',picked:true}],ACCOUNT),/JSON 损坏|超过安全容量/)
    assert.equal(readFileSync(path,'utf8'),input)
  }
}))

test('ordinary intention window excludes protected review and in-flight records across restart',()=>makeHome(dir=>{
  const home=join(dir,'runtime');mkdirSync(home);const clock={value:T},store=opportunities(home,clock),path=join(home,'life-opportunities',ACCOUNT+'.json')
  const videos=[{bvid:BV,title:'可信标题',picked:true}]
  const ids=[]
  for(let i=0;i<20;i++){
    const entry=store.beginHomeDiscovery(String(i+1).padStart(24,'0'),{ok:true,verified:true,videos},ACCOUNT)
    assert.equal(entry.ok,true);ids.push(entry.id)
    assert.equal(store.completeExploration(entry.id,BV,{ok:true,bvid:BV,title:'可信标题'},ACCOUNT).ok,true)
    if(i===1)assert.equal(store.startWriteBundle(entry.id,BV,['like_video','comment_video'],ACCOUNT).ok,true)
    else assert.equal(store.recordExplorationWrite(entry.id,'comment_video',BV,'uncertain',ACCOUNT).ok,true)
  }
  const raw=JSON.parse(readFileSync(path,'utf8'));assert.equal(raw.version,1)
  const protectedRows=JSON.parse(JSON.stringify(raw.intentions))
  for(let i=0;i<20;i++)assert.equal(store.beginHomeExploration(String(100+i).padStart(24,'0'),videos,ACCOUNT).ok,true)
  const next=JSON.parse(readFileSync(path,'utf8'));assert.equal(next.version,2);assert.equal(next.intentions.length,40)
  assert.deepEqual(next.intentions.slice(0,20),protectedRows)
  const snapshot=join(dir,'snapshot');assert.equal(createColdSnapshot({root:home,destination:snapshot,stoppedConfirmed:true,checkStopped:()=>({ok:true})}).ok,true)
  assert.equal(readFileSync(join(snapshot,'payload','life-opportunities',ACCOUNT+'.json'),'utf8'),readFileSync(path,'utf8'))
  // The 12-row history is filled by earlier protected rows with the same
  // clock. Use only production-created records; status must not modify them.
  const beforeView=readFileSync(path,'utf8')
  const reopened=opportunities(home,clock);assert.equal(reopened.reservationIntentions().length,40)
  const view=reopened.status();assert.equal(view.intentions.length,12)
  assert.ok(view.intentions.every(x=>x.episodeStatus==='review'||x.writeBundle))
  assert.equal(view.currentIntentions.length,20)
  assert.ok(view.currentIntentions.every(x=>!x.writeBundle&&x.episodeStatus!=='review'&&x.creatorUid===undefined))
  assert.deepEqual(opportunities(home,clock,()=>({dedeuserid:'9281505'})).status().currentIntentions,[])
  assert.equal(readFileSync(path,'utf8'),beforeView)
  assert.equal(opportunities(home,clock,()=>({dedeuserid:'9281505'})).reservationIntentions().length,0)
  assert.equal(reopened.beginHomeDiscovery('1'.padStart(24,'0'),{ok:true,verified:true,videos},ACCOUNT).created,false)
  assert.equal(reopened.continuations({limit:20}).length,20)
  assert.ok(reopened.continuations({limit:20}).every(x=>!x.writeBundle&&x.status!=='review'))
  next.intentions[25].status='completed';next.intentions[25].episodeStatus='completed';writeFileSync(path,JSON.stringify(next))
  assert.equal(reopened.beginHomeExploration('a'.repeat(24),videos,ACCOUNT).ok,true)
  const final=JSON.parse(readFileSync(path,'utf8'));assert.equal(final.intentions.length,40)
  assert.deepEqual(final.intentions.slice(0,20),protectedRows)
  assert.ok(!final.intentions.some(x=>x.id===next.intentions[25].id))
  const protectedBundle=final.intentions[1].writeBundle
  assert.equal(reopened.recordWriteBundleChild(ids[1],protectedBundle.id,'like_video',BV,'verified',ACCOUNT).ok,true)
  assert.equal(reopened.recordWriteBundleChild(ids[1],protectedBundle.id,'comment_video',BV,'blocked',ACCOUNT).ok,true)
  const settled=JSON.parse(readFileSync(path,'utf8'));assert.equal(settled.version,2)
  assert.deepEqual(settled.intentions.filter(x=>x.status==='review'),protectedRows.filter(x=>x.status==='review'))
  assert.equal(reopened.updateThoughts({accountTag:ACCOUNT,offered:[],updates:[{op:'retain',text:'想了解另一件事'}],isCurrent:()=>true}).ok,true)
  const v3=JSON.parse(readFileSync(path,'utf8'));assert.equal(v3.version,3);assert.deepEqual(v3.intentions,settled.intentions);assert.equal(v3.thoughts.length,1)
}))

test('UTF-8 write budget refuses growth beyond readable bytes without touching valid old ledger',()=>makeHome(dir=>{
  const clock={value:T},store=opportunities(dir,clock),path=join(dir,'life-opportunities',ACCOUNT+'.json')
  const videos=[{bvid:BV,title:'可信标题',picked:true}]
  assert.equal(store.beginHomeExploration('a'.repeat(24),videos,ACCOUNT).ok,true)
  const raw=JSON.parse(readFileSync(path,'utf8'))
  raw.intentions[0].legacyPadding=''
  const spare=1024*1024-Buffer.byteLength(JSON.stringify(raw))-16
  raw.intentions[0].legacyPadding='鱼'.repeat(Math.floor(spare/3))
  const original=JSON.stringify(raw);writeFileSync(path,original)
  assert.ok(Buffer.byteLength(original)<=1024*1024)
  assert.equal(store.intentions({includeClosed:true,limit:20}).length,1)
  assert.throws(()=>store.beginHomeExploration('b'.repeat(24),videos,ACCOUNT),/写入超过安全容量/)
  assert.throws(()=>store.updateThoughts({accountTag:ACCOUNT,offered:[],updates:[{op:'retain',text:'以后想了解这个问题'}],isCurrent:()=>true}),/写入超过安全容量/)
  assert.equal(readFileSync(path,'utf8'),original)
  assert.equal(store.intentions({includeClosed:true,limit:20}).length,1)
}))

// CP2: the model owns thoughts, the host owns identity, scope and persistence.
test('open thoughts are independent of activity history, use v3 only on write and survive cold snapshot',()=>makeHome(dir=>{
  const root=join(dir,'runtime');mkdirSync(root);const clock={value:T},store=opportunities(root,clock),path=join(root,'life-opportunities',ACCOUNT+'.json');
  const source=store.list()[0];assert.equal(store.decide(source.id,'inspect',{result:'verified-metadata',title:'真实标题'}).ok,true)
  const before=JSON.parse(readFileSync(path,'utf8'));assert.equal(before.version,1)
  const update=(updates,offered=store.retainedThoughts(ACCOUNT),isCurrent=()=>true)=>store.updateThoughts({accountTag:ACCOUNT,offered,updates,isCurrent})
  assert.deepEqual(update([]),{ok:true,changed:0});assert.equal(JSON.parse(readFileSync(path,'utf8')).version,1)
  assert.equal(update([{op:'retain',text:'以后想了解黑洞里的时间'},{op:'retain',text:'也想找主人聊聊刚才的疑问'}]).ok,true)
  const original=store.retainedThoughts(ACCOUNT);assert.equal(original.length,2);assert.notEqual(original[0].id,original[1].id)
  assert.equal(JSON.parse(readFileSync(path,'utf8')).version,3);assert.deepEqual(store.reservationIntentions(),before.intentions)
  clock.value+=1;assert.equal(update([{op:'revise',id:original[0].id,text:'想先弄懂引力'},{op:'release',id:original[1].id}]).ok,true)
  const reopened=opportunities(root,clock);const retained=reopened.retainedThoughts(ACCOUNT);assert.equal(retained.length,1);assert.equal(retained[0].text,'想先弄懂引力');assert.equal(retained[0].createdAt,T)
  const bytes=readFileSync(path,'utf8');assert.equal(update([{op:'release',id:original[0].id}],original).ok,false);assert.equal(readFileSync(path,'utf8'),bytes)
  assert.equal(store.beginHomeExploration('c'.repeat(24),[{bvid:BV,title:'真实标题',picked:true}],ACCOUNT).ok,true);assert.deepEqual(reopened.status().retainedThoughts,retained)
  assert.equal(createColdSnapshot({root,destination:join(dir,'snap'),stoppedConfirmed:true,checkStopped:()=>({ok:true})}).ok,true)
  assert.equal(readFileSync(join(dir,'snap','payload','life-opportunities',ACCOUNT+'.json'),'utf8'),readFileSync(path,'utf8'))
  assert.equal(update([{op:'release',id:retained[0].id}],retained).ok,true);assert.deepEqual(store.retainedThoughts(ACCOUNT),[]);assert.equal(JSON.parse(readFileSync(path,'utf8')).version,3)
}))

test('thought batch is atomic: unknown references, secret text, switch, lock and stale revision cannot partially modify',()=>makeHome(dir=>{
  const clock={value:T};let currentCred=credential;const store=opportunities(dir,clock,()=>currentCred)
  const update=(updates,offered=store.retainedThoughts(ACCOUNT),isCurrent=()=>true)=>store.updateThoughts({accountTag:ACCOUNT,offered,updates,isCurrent})
  assert.equal(update([{op:'retain',text:'留着这个小小的疑问'}]).ok,true)
  const old=store.retainedThoughts(ACCOUNT),path=join(dir,'life-opportunities',ACCOUNT+'.json'),before=readFileSync(path,'utf8')
  for(const bad of [{op:'retain',text:'access_token=synthetic-secret'},{op:'retain',text:'不合法',id:old[0].id},{op:'release',id:'fabricated'},{op:'revise',id:old[0].id,text:'\u0000控制字符'},{op:'unknown'}]){
    assert.equal(update([{op:'retain',text:'也许以后了解另一个问题'},bad],old).ok,false);assert.equal(readFileSync(path,'utf8'),before)
  }
  assert.equal(update([{op:'release',id:old[0].id}],[],()=>true).ok,false)
  assert.equal(update([{op:'release',id:old[0].id}],old,()=>false).ok,false)
  assert.equal(withLifeOpportunityLedgerLock(dir,()=>update([{op:'release',id:old[0].id}],old)).ok,false)
  currentCred={dedeuserid:'9281505',sessdata:'other'};assert.equal(store.retainedThoughts(ACCOUNT),null);assert.equal(update([{op:'release',id:old[0].id}],old).ok,false);assert.deepEqual(store.status().retainedThoughts,[])
  assert.equal(readFileSync(path,'utf8'),before)
}))

test('ordinary Life retains, revises and releases only in its chosen private step, with no tool',()=>makeHome(async dir=>{
  const clock={value:T};const store=opportunities(dir,clock);let calls=0,phase=0,promptSeen='',generation=0
  const agent=createAutonomousPlanner({dataDir:dir,now:()=>clock.value,getConfig:()=>({...cfg,homeRecommendationsEnabled:true}),getLifeAccountTag:()=>ACCOUNT,getLifeAccountGeneration:()=>generation,
    getTodos:()=>[],getLifeOpportunities:()=>store.list(),getRetainedThoughts:x=>store.retainedThoughts(x),updateRetainedThoughts:x=>store.updateThoughts(x),
    getLifeCapabilities:()=>[{id:'bilibili.video-explore',risk:'read'}],
    invokeModel:async prompt=>{calls++;promptSeen=prompt;const old=store.retainedThoughts(ACCOUNT);
      if(!prompt.startsWith('【Life 自主选择后的私域独处】')){assert.match(prompt,old.length?/仅内部生活理解/:/仅新增，不提供已有想法或引用/);return JSON.stringify({action:'consider_inner_life',deepen_inner_life:true})}
      if(phase===0)return JSON.stringify({action:'consider_inner_life',intention_updates:[{op:'retain',text:'我想了解星星的光'},{op:'retain',text:'以后想和主人聊聊'}]});
      if(phase===1)return JSON.stringify({action:'consider_inner_life',intention_updates:[{op:'revise',id:old[0].id,text:'想了解星星的颜色'},{op:'release',id:old[1].id}]});
      if(phase===2){generation++;return JSON.stringify({action:'consider_inner_life',intention_updates:[{op:'release',id:old[0].id}]})}
      return JSON.stringify({action:'consider_inner_life'})},
    executeRead:async()=>{assert.fail('not a read')},updateTodo:async()=>{assert.fail('not a todo')},reflect:async()=>{assert.fail('not reflection')}})
  assert.equal((await agent.tick()).action,'consider_inner_life');assert.match(promptSeen,/intention_updates/);assert.equal(calls,2);assert.equal(store.retainedThoughts(ACCOUNT).length,2)
  phase=1;clock.value+=6*60_000;assert.equal((await agent.tick()).action,'consider_inner_life');assert.match(promptSeen,/我想了解星星的光/);assert.equal(calls,4);assert.equal(store.retainedThoughts(ACCOUNT)[0].text,'想了解星星的颜色')
  phase=2;clock.value+=6*60_000;await agent.tick();assert.equal(calls,6);assert.equal(store.retainedThoughts(ACCOUNT).length,1)
}))

test('CP4 recently revised thought stays offered without changing ledger order or scope',()=>makeHome(async dir=>{
 const clock={value:T},store=opportunities(dir,clock),text=i=>String(i)+'星'.repeat(479)
 const update=updates=>assert.ok(store.updateThoughts({accountTag:ACCOUNT,offered:store.retainedThoughts(ACCOUNT),updates,isCurrent:()=>true}).ok)
 update(Array.from({length:8},(_,i)=>({op:'retain',text:text(i+1)})))
 const original=store.retainedThoughts(ACCOUNT)
 clock.value+=1000
 update([{op:'revise',id:original[4].id,text:text(0)}])
 clock.value+=1000
 update([{op:'retain',text:text(9)}])
 const all=store.retainedThoughts(ACCOUNT)
 let prompt=''
 const agent=createAutonomousPlanner({dataDir:dir,now:()=>clock.value,getConfig:()=>({...cfg,homeRecommendationsEnabled:true}),getLifeAccountTag:()=>ACCOUNT,
  getTodos:()=>[],getLifeOpportunities:()=>store.list(),getRetainedThoughts:s=>store.retainedThoughts(s),updateRetainedThoughts:req=>store.updateThoughts(req),
  getLifeCapabilities:()=>[{id:'bilibili.video-explore',risk:'read'}],
  invokeModel:async p=>{prompt=p;if(!p.startsWith('【Life 自主选择后的私域独处】'))return JSON.stringify({action:'consider_inner_life',deepen_inner_life:true});return JSON.stringify({action:'consider_inner_life',intention_updates:[{op:'release',id:original[0].id}]})},
  executeRead:async()=>assert.fail(),updateTodo:async()=>assert.fail(),reflect:async()=>assert.fail()})
 await agent.tick()
 const offered=prompt.split('【自己选择保留的想法，仅内部生活理解】')[1].split('。')[0]
 assert.ok(offered.length<=2400)
 assert.deepEqual(JSON.parse(offered),[all[8],all[4],all[7],all[6]])
 assert.deepEqual(store.retainedThoughts(ACCOUNT),all)
 assert.deepEqual(all.slice(0,8).map(x=>x.id),original.map(x=>x.id))
}))

// A5/A5b: expiry limits ordinary motivation, not owner access to unresolved receipts.
test('expired protected single and bundle receipts stay visible to their owner, never become candidates',()=>makeHome(dir=>{
 const clock={value:T},store=opportunities(dir,clock),videos=[{bvid:BV,title:'可信标题',picked:true}]
 const entries=[]
 for(const id of ['1','2','3']){
  const row=store.beginHomeDiscovery(id.padStart(24,'0'),{ok:true,verified:true,videos},ACCOUNT);assert.ok(row.ok);assert.ok(store.completeExploration(row.id,BV,{ok:true,bvid:BV,title:'可信标题'},ACCOUNT).ok);entries.push(row.id)
 }
 const single=store.startSingleWrite(entries[0],BV,'comment_video',ACCOUNT),bundle=store.startWriteBundle(entries[1],BV,['like_video','comment_video'],ACCOUNT)
 assert.ok(single.ok&&bundle.ok);assert.ok(store.recordWriteBundleChild(entries[1],bundle.bundleId,'like_video',BV,'verified',ACCOUNT).ok)
 assert.ok(store.recordExplorationWrite(entries[2],'comment_video',BV,'uncertain',ACCOUNT).ok)
 clock.value+=15*86400000
 const path=join(dir,'life-opportunities',ACCOUNT+'.json'),before=readFileSync(path,'utf8'),reopened=opportunities(dir,clock),view=reopened.status()
 assert.equal(view.intentions.length,0);assert.equal(view.currentIntentions.length,0);assert.equal(reopened.continuations({limit:20}).length,0)
 assert.deepEqual(new Set(view.protectedIntentions.map(x=>x.id)),new Set(entries))
 const a=view.protectedIntentions.find(x=>x.id===entries[0]),b=view.protectedIntentions.find(x=>x.id===entries[1]),c=view.protectedIntentions.find(x=>x.id===entries[2]);assert.equal(a.writeBundle.single,true);assert.equal(b.writeBundle.next,1);assert.equal(b.writeOutcomes[0].status,'verified');assert.equal(c.status,'review')
 assert.ok(!JSON.stringify(view.protectedIntentions).includes(single.bundleId));assert.ok(!JSON.stringify(view.protectedIntentions).includes(bundle.bundleId));assert.equal(readFileSync(path,'utf8'),before)
 assert.deepEqual(opportunities(dir,clock,()=>({dedeuserid:'9281505'})).status().protectedIntentions,[])
 // The original exact late receipt, and ONLY it, can settle despite expiry.
 assert.equal(reopened.recordExplorationWrite(entries[0],'comment_video',BV,'verified',ACCOUNT,'forged').ok,false)
 assert.ok(reopened.recordExplorationWrite(entries[0],'comment_video',BV,'verified',ACCOUNT,single.bundleId).ok)
 assert.ok(reopened.recordWriteBundleChild(entries[1],bundle.bundleId,'comment_video',BV,'uncertain',ACCOUNT).ok)
 assert.equal(reopened.continuations({limit:20}).length,0);assert.deepEqual(new Set(reopened.status().protectedIntentions.map(x=>x.id)),new Set(entries.slice(1)))
}))


// A5b: rename visibility and directory durability are distinct local outcomes.
test('single-write receipt reports post-rename durability uncertainty and never reopens the action',()=>makeHome(dir=>{
 const clock={value:T},videos=[{bvid:BV,title:'可信标题',picked:true}],changes=[]
 let failSync=false,syncCalls=0
 const store=createLifeOpportunities({stateDir:dir,getCredential:()=>credential,getInterestEvidence:evidence,now:()=>clock.value,
  onChange:()=>changes.push('changed'),syncDirectory:fd=>{if(failSync&&++syncCalls===2)throw Error('synthetic directory fsync failure');if(fd!==undefined)return fsyncSync(fd)}})
 const source=store.list()[0],opened=store.beginHomeDiscovery('d'.repeat(24),{ok:true,verified:true,videos},ACCOUNT)
 assert.ok(opened.ok);assert.ok(store.completeExploration(opened.id,BV,{ok:true,bvid:BV,title:'可信标题'},ACCOUNT).ok)
 const reservation=store.startSingleWrite(opened.id,BV,'comment_video',ACCOUNT);assert.ok(reservation.ok)
 failSync=true
 const result=store.recordExplorationWrite(opened.id,'comment_video',BV,'verified',ACCOUNT,reservation.bundleId)
 assert.deepEqual(result,{ok:false,error:'receipt-durability-unknown',id:opened.id,status:'verified'})
 assert.ok(changes.length>=1,'owner view is notified because rename already made the new state visible')
 const reopened=opportunities(dir,clock)
 const protectedRows=reopened.status().protectedIntentions
 assert.equal(protectedRows.length,0,'verified settlement is visible; it is not left as an executable reservation')
 assert.equal(reopened.startSingleWrite(opened.id,BV,'comment_video',ACCOUNT).ok,false,'the exact action cannot be reserved again')
 assert.equal(reopened.recordExplorationWrite(opened.id,'comment_video',BV,'verified',ACCOUNT,reservation.bundleId).ok,false,'the consumed reservation cannot be replayed')
 const ledger=JSON.parse(readFileSync(join(dir,'life-opportunities',ACCOUNT+'.json'),'utf8'))
 assert.deepEqual(ledger.intentions[0].writeOutcomes.map(x=>[x.action,x.status]),[['comment_video','verified']])
}))



test('process exit after rename leaves a durable verified receipt frozen until explicit offline lock recovery',()=>makeHome(dir=>{
  const clock={value:T},videos=[{bvid:BV,title:'可信标题',picked:true}],store=opportunities(dir,clock)
  const opened=store.beginHomeDiscovery('f'.repeat(24),{ok:true,verified:true,videos},ACCOUNT)
  assert.ok(opened.ok)
  assert.ok(store.completeExploration(opened.id,BV,{ok:true,bvid:BV,title:'可信标题'},ACCOUNT).ok)
  const reservation=store.startSingleWrite(opened.id,BV,'comment_video',ACCOUNT)
  assert.ok(reservation.ok)
  const moduleUrl=new URL('../lib/life-opportunities.mjs',import.meta.url).href
  const code=`
    const {createLifeOpportunities}=await import(${JSON.stringify(moduleUrl)});
    const store=createLifeOpportunities({
      stateDir:process.argv[1],
      getCredential:()=>({}),
      getAccountTag:()=>process.argv[2],
      now:()=>${T},
      syncDirectory:(()=>{let n=0;return ()=>{if(++n===2)process.exit(73)}})()
    });
    store.recordExplorationWrite(process.argv[3],'comment_video',${JSON.stringify(BV)},'verified',process.argv[2],process.argv[4]);
    process.exit(74);
  `
  const child=spawnSync(process.execPath,['--input-type=module','-e',code,dir,ACCOUNT,opened.id,reservation.bundleId],{encoding:'utf8'})
  assert.equal(child.status,73,child.stderr||child.stdout)
  const lockPath=join(dir,'life-opportunities-ledger.lock')
  assert.equal(existsSync(lockPath),true,'crash leaves the writer lock for explicit review')
  const raw=JSON.parse(readFileSync(join(dir,'life-opportunities',ACCOUNT+'.json'),'utf8'))
  assert.deepEqual(raw.intentions[0].writeOutcomes.map(x=>[x.action,x.status]),[['comment_video','verified']],
    'rename committed the exact verified receipt before the simulated process exit')
  const reopened=opportunities(dir,clock)
  assert.equal(reopened.startSingleWrite(opened.id,BV,'comment_video',ACCOUNT).error,'life-opportunities-ledger-busy',
    'no new reservation is admitted while the crashed writer lock is unresolved')
  assert.equal(recoverPlannerLockOffline(dir,'life-opportunities-ledger.lock').ok,false,
    'recovery requires explicit confirmation that every plugin instance is stopped')
  assert.equal(recoverPlannerLockOffline(dir,'life-opportunities-ledger.lock',{confirmedAllStopped:true}).removed,true)
  assert.equal(reopened.startSingleWrite(opened.id,BV,'comment_video',ACCOUNT).ok,false,
    'after recovery the already verified action cannot be reserved again')
  assert.equal(reopened.recordExplorationWrite(opened.id,'comment_video',BV,'verified',ACCOUNT,reservation.bundleId).ok,false,
    'the consumed reservation cannot be replayed after restart')
}))


test('process exit after a verified bundle child preserves the next-child cursor across explicit recovery',()=>makeHome(dir=>{

  const clock={value:T},videos=[{bvid:BV,title:'可信标题',picked:true}],store=opportunities(dir,clock)
  const opened=store.beginHomeDiscovery('a'.repeat(24),{ok:true,verified:true,videos},ACCOUNT)
  assert.ok(opened.ok)
  assert.ok(store.completeExploration(opened.id,BV,{ok:true,bvid:BV,title:'可信标题'},ACCOUNT).ok)
  const reservation=store.startWriteBundle(opened.id,BV,['like_video','comment_video'],ACCOUNT)
  assert.ok(reservation.ok)
  const moduleUrl=new URL('../lib/life-opportunities.mjs',import.meta.url).href
  const code=`
    const {createLifeOpportunities}=await import(${JSON.stringify(moduleUrl)});
    const store=createLifeOpportunities({
      stateDir:process.argv[1],getCredential:()=>({}),getAccountTag:()=>process.argv[2],
      now:()=>${T},syncDirectory:(()=>{let n=0;return ()=>{if(++n===2)process.exit(75)}})()
    });
    store.recordWriteBundleChild(process.argv[3],process.argv[4],'like_video',${JSON.stringify(BV)},'verified',process.argv[2]);
    process.exit(76);
  `
  const child=spawnSync(process.execPath,['--input-type=module','-e',code,dir,ACCOUNT,opened.id,reservation.bundleId],{encoding:'utf8'})
  assert.equal(child.status,75,child.stderr||child.stdout)
  const blocked=opportunities(dir,clock)
  assert.equal(blocked.recordWriteBundleChild(opened.id,reservation.bundleId,'like_video',BV,'verified',ACCOUNT).error,
    'life-opportunities-ledger-busy')
  assert.equal(recoverPlannerLockOffline(dir,'life-opportunities-ledger.lock',{confirmedAllStopped:true}).removed,true)
  const reopened=opportunities(dir,clock),row=reopened.status().protectedIntentions.find(x=>x.id===opened.id)
  assert.equal(row.writeBundle.next,1)
  assert.deepEqual(row.writeOutcomes.map(x=>x.action),['like_video'])
  assert.equal(reopened.recordWriteBundleChild(opened.id,reservation.bundleId,'like_video',BV,'verified',ACCOUNT).ok,false,
    'the completed first child is never replayed')
  assert.equal(reopened.recordWriteBundleChild(opened.id,reservation.bundleId,'comment_video',BV,'blocked',ACCOUNT).ok,true,
    'only the exact next child can settle after recovery')
  assert.equal(reopened.status().protectedIntentions.some(x=>x.id===opened.id),false,
    'the blocked remaining child closes the original bundle without replay')
}))

test('bundle child receipt reports post-rename durability uncertainty while preserving the exact next-child cursor',()=>makeHome(dir=>{
 const clock={value:T},videos=[{bvid:BV,title:'可信标题',picked:true}]
 let failSync=false,syncCalls=0
 const store=createLifeOpportunities({stateDir:dir,getCredential:()=>credential,getInterestEvidence:evidence,now:()=>clock.value,
  syncDirectory:fd=>{if(failSync&&++syncCalls===2)throw Error('synthetic directory fsync failure');if(fd!==undefined)return fsyncSync(fd)}})
 const opened=store.beginHomeDiscovery('e'.repeat(24),{ok:true,verified:true,videos},ACCOUNT)
 assert.ok(opened.ok);assert.ok(store.completeExploration(opened.id,BV,{ok:true,bvid:BV,title:'可信标题'},ACCOUNT).ok)
 const reservation=store.startWriteBundle(opened.id,BV,['like_video','comment_video'],ACCOUNT);assert.ok(reservation.ok)
 failSync=true
 const result=store.recordWriteBundleChild(opened.id,reservation.bundleId,'like_video',BV,'verified',ACCOUNT)
 assert.deepEqual(result,{ok:false,error:'receipt-durability-unknown',status:'verified'})
 const reopened=opportunities(dir,clock),row=reopened.status().protectedIntentions.find(x=>x.id===opened.id)
 assert.equal(row.writeBundle.next,1)
 assert.deepEqual(row.writeOutcomes.map(x=>[x.action,x.status]),[['like_video','verified']])
 assert.equal(reopened.recordWriteBundleChild(opened.id,reservation.bundleId,'like_video',BV,'verified',ACCOUNT).ok,false,'settled child cannot be replayed')
 assert.equal(reopened.recordWriteBundleChild(opened.id,reservation.bundleId,'comment_video',BV,'blocked',ACCOUNT).ok,true,'only the exact next child may be settled')
}))


test('legacy in-flight bundle receives an exact byte reservation before an unrelated ledger write',()=>makeHome(dir=>{
 const clock={value:T},store=opportunities(dir,clock),videos=[{bvid:BV,title:'可信标题',picked:true}]
 const opened=store.beginHomeDiscovery('b'.repeat(24),{ok:true,verified:true,videos},ACCOUNT)
 assert.ok(opened.ok);assert.ok(store.completeExploration(opened.id,BV,{ok:true,bvid:BV,title:'可信标题'},ACCOUNT).ok)
 const reservation=store.startWriteBundle(opened.id,BV,['like_video','comment_video','collect_video'],ACCOUNT)
 assert.ok(reservation.ok)
 assert.ok(store.recordWriteBundleChild(opened.id,reservation.bundleId,'like_video',BV,'verified',ACCOUNT).ok)
 const path=join(dir,'life-opportunities',ACCOUNT+'.json'),legacy=JSON.parse(readFileSync(path,'utf8'))
 delete legacy.intentions.find(x=>x.id===opened.id).writeBundle.maxReceiptEntryBytes
 writeFileSync(path,JSON.stringify(legacy)+'\n')
 const cue=store.list()[0]
 assert.ok(store.decide(cue.id,'defer',{reason:'保留现有生活节奏',title:'当前公开资料'}).ok)
 const upgraded=JSON.parse(readFileSync(path,'utf8')),entry=upgraded.intentions.find(x=>x.id===opened.id)
 assert.ok(Number.isSafeInteger(entry.writeBundle.maxReceiptEntryBytes))
 assert.ok(entry.writeBundle.maxReceiptEntryBytes>=Buffer.byteLength(JSON.stringify(entry)))
 assert.equal(entry.writeBundle.id,reservation.bundleId)
 assert.equal(entry.writeBundle.next,1)
 const underReserved=JSON.parse(readFileSync(path,'utf8'))
 const underEntry=underReserved.intentions.find(x=>x.id===opened.id)
 const tooSmall=Buffer.byteLength(JSON.stringify(underEntry))+1
 underEntry.writeBundle.maxReceiptEntryBytes=tooSmall
 writeFileSync(path,JSON.stringify(underReserved)+'\n')
 const thoughts=store.retainedThoughts(ACCOUNT)
 assert.ok(store.updateThoughts({accountTag:ACCOUNT,offered:thoughts,updates:[{op:'retain',text:'保留未完成事务的真实下一步'}],isCurrent:()=>true}).ok)
 const recalculated=JSON.parse(readFileSync(path,'utf8')).intentions.find(x=>x.id===opened.id)
 assert.ok(recalculated.writeBundle.maxReceiptEntryBytes>tooSmall,
   'an under-sized stored reservation is recomputed from the exact remaining-child cursor')
 assert.ok(store.recordWriteBundleChild(opened.id,reservation.bundleId,'comment_video',BV,'verified',ACCOUNT).ok)
 assert.equal(store.status().protectedIntentions.find(x=>x.id===opened.id).writeBundle.next,2)
 assert.ok(store.recordWriteBundleChild(opened.id,reservation.bundleId,'collect_video',BV,'blocked',ACCOUNT).ok)
 assert.equal(store.status().protectedIntentions.some(x=>x.id===opened.id),false)
}))

test('unrelated Life writes cannot consume reserved UTF-8 receipt headroom',()=>makeHome(dir=>{
 const clock={value:T},store=opportunities(dir,clock),videos=[{bvid:BV,title:'可信标题',picked:true}]
 const opened=store.beginHomeDiscovery('c'.repeat(24),{ok:true,verified:true,videos},ACCOUNT)
 assert.ok(opened.ok);assert.ok(store.completeExploration(opened.id,BV,{ok:true,bvid:BV,title:'可信标题'},ACCOUNT).ok)
 const reservation=store.startSingleWrite(opened.id,BV,'comment_video',ACCOUNT)
 assert.ok(reservation.ok)
 const path=join(dir,'life-opportunities',ACCOUNT+'.json'),raw=JSON.parse(readFileSync(path,'utf8'))
 const entry=raw.intentions.find(x=>x.id===opened.id)
 const headroom=entry.writeBundle.maxReceiptEntryBytes-Buffer.byteLength(JSON.stringify(entry))
 assert.ok(headroom>0)
 let low=0,high=12000,best=null,bestSlack=Infinity
 while(low<=high){
   const middle=Math.floor((low+high)/2),candidate=structuredClone(raw)
   candidate.decisions=Array.from({length:99},(_,i)=>({id:'padding-'+i,action:'skip',at:T,reason:'x'.repeat(middle)}))
   const size=Buffer.byteLength(JSON.stringify(candidate)+'\n'),slack=1024*1024-size-headroom
   if(slack>=0){best=candidate;bestSlack=slack;low=middle+1}else high=middle-1
 }
 assert.ok(best,'the fixture must fit before adding the competing write')
 assert.ok(bestSlack<120,'the fixture leaves less than one decision receipt of free space')
 writeFileSync(path,JSON.stringify(best)+'\n')
 const before=readFileSync(path,'utf8')
 const cue=store.list()[0]
 assert.throws(()=>store.decide(cue.id,'defer',{reason:'r'.repeat(100),title:'t'.repeat(100),result:'z'.repeat(36)}),/写入超过安全容量/)
 assert.equal(readFileSync(path,'utf8'),before,'the competing write cannot spend the reserved receipt bytes')
 const after=store.status().protectedIntentions.find(x=>x.id===opened.id)
 assert.equal(after.writeBundle.single,true)
 assert.equal(after.writeBundle.actions[0],'comment_video')
 assert.equal(after.writeBundle.next,0)
 assert.equal(after.writeOutcomes,undefined)
 assert.equal(store.recordExplorationWrite(opened.id,'comment_video',BV,'verified',ACCOUNT,reservation.bundleId).ok,true,
   'the reserved terminal verified receipt remains writable without consuming the other decision budget')
 const settled=JSON.parse(readFileSync(path,'utf8')).intentions.find(x=>x.id===opened.id)
 assert.deepEqual(settled.writeOutcomes.map(x=>[x.action,x.status]),[['comment_video','verified']])
}))


test('opportunity ledger retries parent-directory sync before writing after first folder creation failed',()=>makeHome(dir=>{
 const clock={value:T};let syncs=0
 const store=createLifeOpportunities({stateDir:dir,getCredential:()=>credential,getInterestEvidence:evidence,now:()=>clock.value,
   syncDirectory:fd=>{syncs++;if(syncs===1)throw Error('injected parent directory sync failure');if(fd!==undefined)fsyncSync(fd)}})
 const source='d'.repeat(24),videos=[{bvid:BV,title:'可信标题',picked:true}]
 assert.throws(()=>store.beginHomeDiscovery(source,{ok:true,verified:true,videos},ACCOUNT),/injected parent directory sync failure/)
 assert.equal(existsSync(join(dir,'life-opportunities',ACCOUNT+'.json')),false)
 const retry=store.beginHomeDiscovery(source,{ok:true,verified:true,videos},ACCOUNT)
 assert.equal(retry.ok,true)
 assert.ok(syncs>=2,'the already-visible folder parent is synchronized again before the retry writes')
 assert.equal(store.reservationIntentions().length,1)
}))
