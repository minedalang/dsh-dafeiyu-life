import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,readdirSync,readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {spawnSync} from 'node:child_process'
import {createRequire} from 'node:module'
import {createSocialSendTransaction} from '../lib/social-send-transaction.mjs'
import {createUnsafeDirectoryLinkOrSkip} from './helpers/unsafe-directory-link.mjs'
const A='a'.repeat(16),B='b'.repeat(16)
const key='dm:12345:msg-id:1'
function setup(t){
  const dir=mkdtempSync(join(tmpdir(),'dsh-sendtx-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  let s=A,generation=0
  const make=()=>createSocialSendTransaction({dataDir:dir,getAccountTag:()=>s,getAccountGeneration:()=>generation,now:()=>1000000})
  return {dir,make,account:v=>{s=v;generation++}}
}
test('durable confirmed DM receipt blocks duplicate even in a new instance',async t=>{
  const x=setup(t);let calls=0
  const send=async()=>{calls++;return {ok:true,receiptId:'remote-msg-secret-123'}}
  assert.equal((await x.make().execute({channel:'dm',eventKey:key},send)).ok,true)
  assert.equal((await x.make().execute({channel:'dm',eventKey:key},send)).reason,'social-send-already-reserved')
  assert.equal(calls,1)
  assert.equal(x.make().inspect().channels.dm.confirmed,1)
  const files=[]
  const traverse=(dir)=>{for(const name of readdirSync(dir,{withFileTypes:true})){
    if(name.isDirectory())traverse(join(dir,name.name))
    else files.push(readFileSync(join(dir,name.name),'utf8'))
  }}
  traverse(join(x.dir,'social-send-transactions'))
  for(const secret of [A,'12345','msg-id','remote-msg-secret','user private message'])assert.doesNotMatch(files.join(' '),new RegExp(secret))
})
test('ambiguous success, absent receipt, thrown transport and false result never retry',async t=>{
  const x=setup(t);let calls=0
  for(const [i,fn] of [
    async()=>({ok:true,receiptId:''}),async()=>{throw Error('transport down')},async()=>({ok:false}),
    async()=>({ok:true,rpid:'0'})
  ].entries()){
    const channel=i===3?'comment':'dm',eventKey='source:'+i
    const run=async()=>{calls++;return fn()}
    const res=await x.make().execute({channel,eventKey},run)
    assert.equal(res.ok,false);assert.equal(res.no_retry,true)
    assert.equal((await x.make().execute({channel,eventKey},run)).reason,'social-send-already-reserved')
  }
  assert.equal(calls,4)
  assert.equal(x.make().inspect().channels.dm.uncertain,3)
  assert.equal(x.make().inspect().channels.comment.uncertain,1)
})
test('a valid comment reply receipt is required and different bubbles have distinct keys',async t=>{
  const x=setup(t),run=async()=>({ok:true,rpid:'9988'})
  assert.equal((await x.make().execute({channel:'comment',eventKey:'source:rpid:0'},run)).ok,true)
  assert.equal((await x.make().execute({channel:'comment',eventKey:'source:rpid:1'},run)).ok,true)
  assert.equal(x.make().inspect().channels.comment.confirmed,2)
})
test('account isolation and scope revocation do not unlock another account',async t=>{
  const x=setup(t),tx=x.make();let resolve
  const pending=tx.execute({channel:'dm',eventKey:key},()=>new Promise(r=>resolve=r))
  await new Promise(r=>setImmediate(r))
  x.account(B)
  assert.equal((await x.make().execute({channel:'dm',eventKey:key},async()=>({ok:true,receiptId:'other-account'}))).ok,true)
  resolve({ok:true,receiptId:'original-account'})
  assert.equal((await pending).reason,'account-changed-after-send')
  assert.equal(tx.inspect().channels.dm.confirmed,1)
  x.account(A)
  assert.equal(tx.inspect().channels.dm.confirmed,1)
  assert.equal((await tx.execute({channel:'dm',eventKey:key},async()=>{throw Error('must not send')})).no_retry,true)
})
test('missing account, missing stable source and invalid channel never call network',async t=>{
  const x=setup(t),tx=x.make();let calls=0,send=()=>{calls++;return Promise.resolve({ok:true,receiptId:'1'})}
  for(const params of [{channel:'dm',eventKey:''},{channel:'follow',eventKey:key},{channel:'dm',eventKey:key,expectedScope:B}]){
    assert.equal((await tx.execute(params,send)).ok,false)
  }
  x.account('')
  assert.equal((await tx.execute({channel:'dm',eventKey:key},send)).reason,'account-scope-unavailable')
  assert.equal(calls,0)
})
test('claim created by a child which crashes before confirmation cannot be re-sent',async t=>{
  const x=setup(t),url=new URL('../lib/social-send-transaction.mjs',import.meta.url).href
  const script=`import {createSocialSendTransaction} from ${JSON.stringify(url)};const t=createSocialSendTransaction({dataDir:process.argv[1],getAccountTag:()=>${JSON.stringify(A)}});await t.execute({channel:'dm',eventKey:${JSON.stringify(key)}},()=>{process.exit(23)})`
  const child=spawnSync(process.execPath,['--input-type=module','-e',script,x.dir],{encoding:'utf8'})
  assert.equal(child.status,23,child.stderr)
  let calls=0
  assert.equal((await x.make().execute({channel:'dm',eventKey:key},async()=>{calls++;return {ok:true,receiptId:'x'}})).no_retry,true)
  assert.equal(calls,0)
  assert.equal(x.make().inspect().channels.dm.attempted,1)
})
test('incomplete transaction and unsafe symlinks fail closed',async t=>{
  const x=setup(t)
  const dir=join(x.dir,'social-send-transactions')
  const outside=mkdtempSync(join(tmpdir(),'dsh-sendtx-out-'))
  t.after(()=>rmSync(outside,{recursive:true,force:true}))
  if(!createUnsafeDirectoryLinkOrSkip(t,outside,dir))return
  assert.equal((await x.make().execute({channel:'dm',eventKey:key},async()=>({ok:true,receiptId:'x'}))).reason,'social-transaction-storage-unsafe')
  assert.deepEqual(readdirSync(outside),[])
})
test('non-directory transaction storage fails closed without any link privileges',async t=>{
  const x=setup(t)
  writeFileSync(join(x.dir,'social-send-transactions'),'not a directory')
  let sends=0
  const result=await x.make().execute({channel:'dm',eventKey:key},async()=>{
    sends++
    return {ok:true,receiptId:'unexpected'}
  })
  assert.equal(result.reason,'social-transaction-storage-unsafe')
  assert.equal(sends,0)
})
test('production endpoints are gated with stable source and separate bubble identity',()=>{
  const index=readFileSync(new URL('../index.js',import.meta.url),'utf8')
  const comment=readFileSync(new URL('../lib/comment-interact.mjs',import.meta.url),'utf8')
  assert.match(index,/socialSendTransaction\.execute\(\{channel:'dm'/)
  assert.equal((index.match(/socialSendTransaction\.execute\(\{channel:'comment'/g)||[]).length,3,
    'dynamic, video and trusted comment agent share one cross-process send barrier')
  assert.match(index,/transactions:inspect\(\(\)=>socialSendTransaction\.inspect\(\)\)/)
  assert.doesNotMatch(comment,/replyIndex:i\+1/,'公开评论不得续发第二条')
  assert.match(comment,/replyIndex:0/,'公开评论只有首条平台发送')
  assert.match(comment,/socialOwnerProof,lifeWillingnessProof/) // first comment is still proof-bound
})

test('offline review may clear only prepared, never attempted or confirmed transactions',async t=>{
  const x=setup(t),tx=x.make()
  assert.equal(tx.reviewNoAttempt({channel:'dm',eventKey:key,confirmation:'wrong'}).reason,'explicit-no-attempt-confirmation-required')
  let callback
  const active=tx.execute({channel:'dm',eventKey:key},()=>new Promise(resolve=>callback=resolve))
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(tx.reviewNoAttempt({channel:'dm',eventKey:key,confirmation:'我已停机核实此消息从未开始平台发送'}).reason,'platform-attempt-cannot-be-cleared')
  callback({ok:true,receiptId:'ack'})
  await active
  assert.equal(tx.reviewNoAttempt({channel:'dm',eventKey:key,confirmation:'我已停机核实此消息从未开始平台发送'}).reason,'platform-attempt-cannot-be-cleared')
})


test('自动代际拒绝不占用发送事务；在途未知仍冻结，已确认仍结算',async t=>{
  const {createAutomaticSessionScope}=await import('../lib/session-integration-policy.mjs')
  const x=setup(t);let policy={mode:'autonomous-life',revision:0},calls=0
  const scope=createAutomaticSessionScope(()=>policy)
  const tx=createSocialSendTransaction({dataDir:x.dir,getAccountTag:()=>A,now:()=>1000000,canStart:scope.current})
  const send=async()=>{calls++;return {ok:true,receiptId:'receipt'}}
  const old=scope.capture()
  await scope.run(old,async()=>{
    await Promise.resolve();policy={mode:'memory-foundation',revision:1};policy={mode:'autonomous-life',revision:2}
    assert.equal(scope.current(),false)
    assert.throws(()=>scope.run(scope.capture(),send),/session-integration-paused/)
    const denied=await tx.execute({channel:'dm',eventKey:key},send)
    assert.equal(denied.notAttempted,true);assert.equal(calls,0)
    assert.equal(tx.inspect().channels.dm.confirmed||0,0)
  })
  assert.equal(scope.current(),true)
  let finish
  const pending=scope.run(scope.capture(),()=>tx.execute({channel:'dm',eventKey:key},()=>new Promise(r=>{finish=r})))
  policy={mode:'memory-foundation',revision:3};finish({ok:true,receiptId:'verified'})
  assert.equal((await pending).ok,true);assert.equal(tx.inspect().channels.dm.confirmed,1)
  // Explicit unscoped command still passes the ORIGINAL transaction checks.
  assert.equal((await tx.execute({channel:'dm',eventKey:key},send)).reason,'social-send-already-reserved')
  policy={mode:'autonomous-life',revision:4};const unknown=scope.run(scope.capture(),()=>tx.execute({channel:'dm',eventKey:key+'-unknown'},()=>new Promise(r=>{finish=r})))
  policy={mode:'memory-foundation',revision:5};finish({ok:false})
  assert.equal((await unknown).no_retry,true);assert.equal(tx.inspect().channels.dm.uncertain,1)
  assert.equal((await tx.execute({channel:'dm',eventKey:key+'-unknown'},send)).reason,'social-send-already-reserved')
  assert.equal(calls,0)
})

test('dev13 observed POST failure evidence persists with original unresolved transaction and cannot release replay barrier',async t=>{
 const x=setup(t);let calls=0
 const send=async()=>{calls++;return {ok:false,failureEvidence:{source:'dm-post',platformCode:137014,messagePresent:true,raw:'SECRET_BODY'}}}
 const first=await x.make().execute({channel:'dm',eventKey:key},send)
 assert.deepEqual(first.failureEvidence,{source:'dm-post',platformCode:137014,messagePresent:true})
 assert.equal(first.no_retry,true);assert.equal(x.make().inspect().channels.dm.uncertain,1)
 const root=join(x.dir,'social-send-transactions');const scope=readdirSync(root)[0];const dm=join(root,scope,'dm');const file=join(dm,readdirSync(dm)[0],'state.json')
 const raw=readFileSync(file,'utf8');assert.equal(JSON.parse(raw).state,'uncertain');assert.deepEqual(JSON.parse(raw).failureEvidence,first.failureEvidence);assert.doesNotMatch(raw,/SECRET_BODY|12345|msg-id/)
 assert.equal((await x.make().execute({channel:'dm',eventKey:key},send)).reason,'social-send-already-reserved');assert.equal(calls,1)
})


test('management health uses current account durable DM failures, not raw exception content or a presumed ban',async t=>{
 const {systemHealthSnapshot}=await import('../lib/system-health-projection.mjs')
 const x=setup(t),tx=x.make();let calls=0
 const result=await tx.execute({channel:'dm',eventKey:key},async()=>{calls++;return {ok:false,failureDiagnostic:{failure_stage:'send-exception',platform_code:137014,error_type:'ResponseCodeException',error:'SECRET_BODY'}}})
 assert.equal(result.no_retry,true)
 const send=x.make().inspect(),health=systemHealthSnapshot({send})
 const issue=health.issues.find(i=>i.id==='send');assert.equal(issue.severity,'warning');assert.equal(issue.title,'历史发送回执待人工核实');assert.match(issue.detail,/137014/);assert.match(issue.detail,/ResponseCodeException/)
 assert.doesNotMatch(issue.detail,/实际私信 POST 返回/);assert.equal(health.issues.some(i=>i.id==='platform-dm-send'),false)
 assert.doesNotMatch(JSON.stringify(send),/SECRET_BODY|msg-id/)
 assert.equal((await x.make().execute({channel:'dm',eventKey:key},async()=>{calls++;return {ok:true,receiptId:'duplicate'}})).ok,false);assert.equal(calls,1)
 x.account(B);assert.equal(systemHealthSnapshot({send:x.make().inspect()}).issues.some(i=>i.id==='send'),false)
 x.account(A);assert.equal(systemHealthSnapshot({send:x.make().inspect()}).issues.some(i=>i.id==='send'),true)
})


test('known daily quota denial never creates a new per-source transaction; old reservations still win',async t=>{
  const x=setup(t),at=new Date(2026,11,17,12).getTime();let now=at,limit=1,calls=0
  let DatabaseSync;try{({DatabaseSync}=createRequire(import.meta.url)('node:sqlite'))}catch{t.skip('node:sqlite unavailable');return}
  const db=new DatabaseSync(join(x.dir,'public-comment-quota.sqlite3'))
  db.exec('CREATE TABLE public_comment_attempt(day TEXT NOT NULL, nonce TEXT PRIMARY KEY)')
  db.prepare('INSERT INTO public_comment_attempt VALUES(?,?)').run('2026-12-17','first');db.close()
  const tx=()=>createSocialSendTransaction({dataDir:x.dir,getAccountTag:()=>A,now:()=>now,getCommentDailyLimit:()=>limit})
  const params={channel:'comment',eventKey:'source:quota:1'},send=async()=>{calls++;return {ok:true,rpid:'123'}}
  assert.equal((await tx().execute(params,send)).notAttempted,true);assert.equal(calls,0)
  assert.equal(tx().inspectEvent(params),null)
  assert.equal((await tx().execute({channel:'dm',eventKey:key},async()=>({ok:true,receiptId:'dm'}))).ok,true)
  limit=2;assert.equal((await tx().execute(params,send)).ok,true)
  const unknown={...params,eventKey:'source:quota:2'}
  assert.equal((await tx().execute(unknown,async()=>({ok:false,notAttempted:true,reason:'global-quota-exhausted'}))).no_retry,true)
  limit=1
  for(const previous of [params,unknown])assert.equal((await tx().execute(previous,send)).reason,'social-send-already-reserved')
  now=new Date(2026,11,18,12).getTime();assert.equal((await tx().execute({...params,eventKey:'source:quota:3'},send)).ok,true)
  assert.equal(calls,2);assert.equal(tx().inspect().channels.comment.uncertain,1)
})

test('disabled quota is pre-reservation; unreadable quota is not evidence of no platform attempt',async t=>{
  const x=setup(t);let limit=0,calls=0
  const tx=createSocialSendTransaction({dataDir:x.dir,getAccountTag:()=>A,getCommentDailyLimit:()=>limit})
  const params={channel:'comment',eventKey:'source:quota:disabled'}
  const send=async()=>{calls++;return {ok:false}}
  assert.equal((await tx.execute(params,send)).notAttempted,true);assert.equal(tx.inspectEvent(params),null);assert.equal(calls,0)
  limit=1;writeFileSync(join(x.dir,'public-comment-quota.sqlite3'),'not sqlite')
  assert.equal((await tx.execute(params,send)).reason,'social-send-result-uncertain');assert.equal(calls,1)
  assert.equal((await tx.execute(params,send)).reason,'social-send-already-reserved')
})

const quotaDenied={ok:false,notAttempted:true,platformAttempted:false,reason:'comment-quota-not-reserved',error:'本日公开评论/回复已达到硬上限 10'}
test('current atomic quota denial releases only its own comment reservation',async t=>{
  const x=setup(t),tx=x.make(),event={channel:'comment',eventKey:'source:quota-race'}
  let calls=0
  const result=await tx.execute(event,async()=>{
    assert.equal((await x.make().execute(event,async()=>{calls++;return {ok:true,rpid:'12'}})).reason,'social-send-already-reserved')
    return quotaDenied
  })
  assert.equal(result.notAttempted,true);assert.equal(tx.inspectEvent(event),null);assert.equal(calls,0)
  assert.equal((await x.make().execute(event,async()=>({ok:true,rpid:'12'}))).ok,true)
  assert.equal((await tx.execute(event,async()=>{calls++;return quotaDenied})).reason,'social-send-already-reserved');assert.equal(calls,0)
})
test('ambiguous, contradictory, other channel and account-changed results remain reserved',async t=>{
  const x=setup(t),tx=x.make()
  for(const [i,result] of [{...quotaDenied,receiptId:'123'},{...quotaDenied,platformAttempted:true},{ok:false,error:quotaDenied.error},{...quotaDenied,no_retry:true}].entries()){
    const event={channel:'comment',eventKey:'source:bad:'+i}
    assert.equal((await tx.execute(event,async()=>result)).no_retry,true)
    assert.equal((await tx.execute(event,async()=>quotaDenied)).reason,'social-send-already-reserved')
  }
  assert.equal((await tx.execute({channel:'dm',eventKey:'source:dm'},async()=>quotaDenied)).no_retry,true)
  const event={channel:'comment',eventKey:'source:account'}
  assert.equal((await tx.execute(event,async()=>{x.account(B);return quotaDenied})).no_retry,true)
  x.account(A);assert.equal((await tx.execute(event,async()=>quotaDenied)).reason,'social-send-already-reserved')
  const switchedBack={channel:'comment',eventKey:'source:account-roundtrip'}
  assert.equal((await tx.execute(switchedBack,async()=>{x.account(B);x.account(A);return quotaDenied})).no_retry,true)
  assert.equal((await tx.execute(switchedBack,async()=>quotaDenied)).reason,'social-send-already-reserved')
})


test('directory-sync failure after platform success leaves an uncertain non-replayable transaction',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'dsh-sendtx-durability-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  let fail=false,calls=0
  const tx=createSocialSendTransaction({dataDir:dir,getAccountTag:()=>A,now:()=>1000000,
    syncDirectory:()=>{if(fail)throw Error('injected directory fsync failure')}})
  const result=await tx.execute({channel:'dm',eventKey:'dm:durability:1'},async()=>{
    calls++;fail=true
    return {ok:true,receiptId:'platform-receipt-secret'}
  })
  assert.equal(result.ok,false)
  assert.equal(result.no_retry,true)
  assert.equal(result.reason,'social-send-result-uncertain')
  assert.equal(calls,1)
  assert.equal(tx.inspect().channels.dm.uncertain,1,
    'the post-send state remains visibly uncertain after the atomic replacement')
  fail=false
  const retry=await tx.execute({channel:'dm',eventKey:'dm:durability:1'},async()=>{
    calls++;return {ok:true,receiptId:'duplicate'}
  })
  assert.equal(retry.reason,'social-send-already-reserved')
  assert.equal(calls,1,'directory durability uncertainty cannot cause a second platform send')
})


test('pre-send directory-sync failure keeps the opaque reservation and never enters the platform adapter',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'dsh-sendtx-preflight-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  let syncs=0,calls=0
  const tx=createSocialSendTransaction({dataDir:dir,getAccountTag:()=>A,now:()=>1000000,
    syncDirectory:()=>{syncs++;if(syncs===5)throw Error('injected prepared-record directory sync failure')}})
  const params={channel:'dm',eventKey:'dm:preflight-durability:1'}
  const result=await tx.execute(params,async()=>{calls++;return {ok:true,receiptId:'must-not-send'}})
  assert.equal(result.ok,false)
  assert.equal(result.no_retry,true)
  assert.equal(result.reason,'social-transaction-preflight-incomplete')
  assert.equal(calls,0,'the platform adapter is entered only after durable reservation and attempted state')
  assert.equal((await tx.execute(params,async()=>{calls++;return {ok:true,receiptId:'duplicate'}})).reason,
    'social-send-already-reserved')
  assert.equal(calls,0)
})


test('a failed parent-directory sync is retried even when the directory is already visible',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'dsh-sendtx-parent-retry-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  let syncs=0,calls=0
  const tx=createSocialSendTransaction({dataDir:dir,getAccountTag:()=>A,now:()=>1000000,
    syncDirectory:()=>{syncs++;if(syncs===1)throw Error('injected parent directory sync failure')}})
  const params={channel:'dm',eventKey:'dm:parent-sync-retry:1'}
  const first=await tx.execute(params,async()=>{calls++;return {ok:true,receiptId:'first'}})
  assert.equal(first.reason,'social-transaction-storage-unsafe')
  assert.equal(calls,0,'the first attempt fails before creating a per-message transaction or calling the platform')
  const second=await tx.execute(params,async()=>{calls++;return {ok:true,receiptId:'second'}})
  assert.equal(second.ok,true)
  assert.equal(calls,1)
  assert.ok(syncs>=7,'existing parent entries are synchronized again before the send')
})
