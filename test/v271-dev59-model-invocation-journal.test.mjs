import {symlinkOrSkip} from './test-platform-fixtures.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,rmSync,symlinkSync,statSync,existsSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {runHostModelText} from '../lib/host-model-call.mjs'
import {createModelInvocationJournal} from '../lib/model-invocation-journal.mjs'

const create=(t)=>{
  const dir=mkdtempSync(join(tmpdir(),'dsh-model-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  let account='a'.repeat(16)
  return {dir,getAccount:()=>account,setAccount:s=>{account=s},
    journal:createModelInvocationJournal({dataDir:dir,getAccountTag:()=>account,now:()=>Date.parse('2026-11-10T08:00:00Z')})}
}
test('model journal never stores prompts, credentials, provider error body or raw platform UID',t=>{
  const {dir,journal}=create(t)
  assert.equal(journal.record({scene:'interaction',provider:'host',model:'unknown',durationMs:80,error:Error('502 secret-cookie user private content')}),true)
  const row=journal.recent()[0]
  assert.equal(row.errorKind,'gateway-or-upstream')
  assert.equal(row.tokenUsage,'not-reported')
  assert.equal(row.coverage,'host-model-call')
  const raw=readFileSync(join(dir,'model-invocations','a'.repeat(16)+'.jsonl'),'utf8')
  assert.doesNotMatch(raw,/secret-cookie|private content|user private/)
  assert.equal(journal.record({scene:'private message 1234567890',provider:'https://secret/path',model:'modelName',durationMs:Infinity}),true)
  assert.equal(journal.recent().at(-1).scene,'other')
  assert.equal(journal.recent().at(-1).provider,'unavailable')
  assert.equal(journal.recent().at(-1).durationMs,0)
})
test('model journal retains only typed failure evidence from a host stream',async t=>{
 const {dir,journal}=create(t)
 const llm={async *stream(){yield {type:'finish',reason:{kind:'error',failure:{
  code:'ECONNRESET',status:503,requestId:'req_20261221_abcdef12',type:'server_error',message:'stream ended unexpectedly secret-cookie private prompt'
 }}}}}
 await assert.rejects(runHostModelText({llm,custom:{provider:'fixture-provider',model:'fixture-model'},prompt:'fixture prompt'}),error=>{
  assert.equal(journal.record({scene:'behaviorDecision',provider:'fixture-provider',model:'fixture-model',error}),true)
  return true
 })
 const row=journal.recent()[0]
 assert.equal(row.errorKind,'gateway-or-upstream')
 assert.deepEqual(row.failureEvidence,{category:'upstream-gateway',httpStatus:503,hostCode:'',transportCode:'ECONNRESET',providerErrorType:'server_error',requestId:'req_20261221_abcdef12'})
 const raw=readFileSync(join(dir,'model-invocations','a'.repeat(16)+'.jsonl'),'utf8')
 assert.doesNotMatch(raw,/secret-cookie|private prompt|fixture prompt/)
})
test('model journal returns only current verified account and fails closed without account',t=>{
  const {journal,setAccount}=create(t)
  journal.record({scene:'interaction'})
  setAccount('b'.repeat(16))
  assert.deepEqual(journal.recent(),[])
  assert.equal(journal.record({scene:'memory',expectedScope:'a'.repeat(16)}),false, 'an in-flight old account call cannot be logged under a new account')
  assert.deepEqual(journal.recent(),[])
  assert.equal(journal.record({scene:'memory'}),true)
  setAccount('a'.repeat(16))
  assert.equal(journal.recent().length,1)
  setAccount('')
  assert.deepEqual(journal.recent(),[])
  assert.equal(journal.record({scene:'interaction'}),false)
})
test('model journal retains bounded recent history and rotates rather than silently stopping',t=>{
  const {dir,journal}=create(t)
  for(let n=0;n<5000;n++)assert.equal(journal.record({scene:'interaction',model:'model',trigger:'host',durationMs:n}),true)
  const prefix=join(dir,'model-invocations','a'.repeat(16)+'.jsonl')
  assert.ok(existsSync(prefix+'.old'))
  assert.ok(statSync(prefix).size<512*1024+500)
  assert.ok(statSync(prefix+'.old').size<512*1024+500)
  const rows=journal.recent(30)
  assert.equal(rows.length,30)
  assert.equal(rows.at(-1).durationMs,4999)
})
test('model journal refuses symlink journal and does not modify pointed-to target',t=>{
  const {dir,journal}=create(t)
  journal.record()
  const account='a'.repeat(16)
  const target=join(dir,'payload.txt')
  const path=join(dir,'model-invocations',account+'.jsonl.old')
  if (!symlinkOrSkip(t,target,path)) return
  assert.equal(journal.record(),false)
  assert.deepEqual(journal.recent(),[])
  assert.equal(existsSync(target),false)
})
test('management UI and host API show only account-scoped host call coverage',()=>{
  const root=new URL('../',import.meta.url)
  const index=readFileSync(new URL('index.js',root),'utf8')
  const js=readFileSync(new URL('lib/management-console.js',root),'utf8')
  const html=readFileSync(new URL('lib/management-console.html',root),'utf8')
  assert.match(index,/path === '\/api\/bili-duty\/model-invocations'/)
  assert.match(index,/videoHeadlessCallsNotCovered:false/)
  assert.match(js,/request\('\/model-invocations',undefined, \{pageScope\}\)/)
  assert.match(js,/此列表仅覆盖留存的宿主模型调用记录/)
  assert.match(js,/f\.transportCode/)
  assert.match(js,/f\.requestId/)
  assert.match(html,/id="models-invocation-recent"/)
})

test('request validation failure retains known route and safe failure kind',t=>{
 const {journal}=create(t);
 journal.record({scene:'interaction',provider:'deepseek-official',model:'deepseek-flash',error:Error('does not support reasoning effort "medium" secret-token')});
 const row=journal.recent()[0];assert.equal(row.errorKind,'invalid-request');assert.equal(row.provider,'deepseek-official');assert.equal(row.model,'deepseek-flash');assert.doesNotMatch(JSON.stringify(row),/secret-token/);
});

 test('daily summary uses retained current account rows, not the recent view or reservations',t=>{
  const {journal,setAccount}=create(t);const at=Date.parse('2026-11-10T08:00:00Z');
  for(let i=0;i<105;i++)assert.equal(journal.record({scene:'interaction',trigger:'incoming-dm',purpose:'social-decision',admitted:true,at}),true);
  journal.record({scene:'behaviorDecision',admitted:false,error:Error('timeout'),at});
  journal.record({scene:'video-summary',at});journal.record({scene:'interaction',trigger:'incoming-comment',purpose:'expression-review',at});
  journal.record({scene:'interaction',at:at-86400000});
  const d=journal.dailySummary();assert.equal(d.total,108);assert.equal(d.dm,105);assert.equal(d.socialDecision,105);assert.equal(d.comment,1);assert.equal(d.expressionReview,1);assert.equal(d.behaviorDecision,1);assert.equal(d.notAdmitted,1);assert.equal(d.professional,1);assert.equal(d.failed,1);
  setAccount('b'.repeat(16));assert.equal(journal.dailySummary().total,0);
 });

test('finish usage is bounded to final numeric fields, including paid failures, without guessing missing costs',async t=>{
 const {reportedTokens}=await import('../lib/model-invocation-journal.mjs')
 const {dir,journal,setAccount,getAccount}=create(t)
 assert.equal(journal.privateUsageHint(),'')
 for(const [kind,usage] of [['stop',{inputTokens:11,outputTokens:2,secret:'never-keep'}],
   ['max-tokens',{totalTokens:20,inputTokens:15,outputTokens:5}],['stop',{totalTokens:'30'}],['stop',undefined]]){
   const llm={async *stream(){
     yield {type:'text-delta',text:'回答',usage:{totalTokens:100}}
     yield {type:'finish',reason:{kind},usage}
   }}
   let tokens,error
   try{await runHostModelText({llm,custom:{provider:'fixture',model:'fixture'},prompt:'private-prompt',onUsage:u=>{tokens=reportedTokens(u)}})}
   catch(e){error=e}
   assert.equal(Boolean(error),kind==='max-tokens')
   assert.ok(journal.record({tokens,admitted:true,error}))
 }
 journal.record({tokens:30,admitted:false})
 journal.record({tokens:0,admitted:true,at:Date.parse('2026-11-09T08:00:00Z')})
 const [a,b]=journal.usageHistory()
 assert.deepEqual([a.records,a.reported,a.reportedTokens,b.records,b.reported,b.reportedTokens],[4,2,33,1,1,0])
 assert.match(journal.privateUsageHint(),/33 Token/)
 assert.doesNotMatch(readFileSync(join(dir,'model-invocations',getAccount()+'.jsonl'),'utf8'),/never-keep|回答|private-prompt/)
 assert.equal(reportedTokens({totalTokens:-1}),null)
 assert.equal(reportedTokens({inputTokens:3}),null)
 assert.equal(reportedTokens({outputTokens:2,inputTokens:Number.MAX_SAFE_INTEGER}),null)
 const reopened=createModelInvocationJournal({dataDir:dir,getAccountTag:getAccount,now:()=>Date.parse('2026-11-10T08:00:00Z')})
 assert.deepEqual(reopened.usageHistory(),[a,b])
 setAccount('b'.repeat(16))
 assert.equal(journal.privateUsageHint(),'')
 journal.record({admitted:true})
 assert.match(journal.privateUsageHint(),/总量未知/)
 assert.equal(journal.usageHistory()[0].reportedTokens,null)
})

test('vision metering never attributes a late result to another account and does not turn rejection into success',async t=>{
 const {journal,setAccount,getAccount}=create(t)
 const opts={expectedScope:getAccount(),route:{provider:'local',model:'fixture'},trigger:'study'}
 await assert.rejects(journal.measureVision(opts,async meter=>{
   meter.probePhase('stream')
   meter.onUsage({totalTokens:41})
   throw Error('timeout')
 }),/timeout/)
 assert.equal(journal.usageHistory()[0].reportedTokens,41)
 await journal.measureVision(opts,async meter=>{
   meter.probePhase('stream')
   setAccount('c'.repeat(16))
   meter.onUsage({totalTokens:111})
 })
 assert.deepEqual(journal.recent(),[])
 setAccount(opts.expectedScope)
 assert.equal(journal.recent().length,1)
 assert.equal(journal.recent()[0].result,'failed')
})

test('management invocation detail displays partial coverage, missing reports and read failures separately',async()=>{
 const src=readFileSync(new URL('../lib/management-console.js',import.meta.url),'utf8')
 const start=src.indexOf('  const loadModelInvocationDetails=')
 const code=src.slice(start,src.indexOf('  const loadModelUsage=',start))
 const target={}
 let data={entries:[{admitted:true,tokenUsage:'host-reported',totalTokens:42,result:'failed'},
   {admitted:false,totalTokens:88,tokenUsage:'host-reported'},{totalTokens:'bad-usage'}],
   usageHistory:[{records:2,reported:1,reportedTokens:42}]}
 const load=new Function('$','request',code+'\nreturn loadModelInvocationDetails')(()=>target,async()=>data)
 await load()
 assert.match(target.textContent,/1 条已报告，共 42 Token/)
 assert.equal(target.textContent.match(/Token 未报告/g).length,2)
 assert.doesNotMatch(target.textContent,/88 Token|bad-usage/)
 data={entries:[]};await load()
 assert.match(target.textContent,/暂无可核验/)
 data=null;await load()
 assert.match(target.textContent,/暂不可读/)
})

test('final usage aliases agree, partial or contradictory reports stay unknown and tools remain isolated',async t=>{
 const {reportedTokens}=await import('../lib/model-invocation-journal.mjs')
 const {journal}=create(t)
 for(const [usage,expected] of [[{total_tokens:0},0],[{input_tokens:9,output_tokens:2},11],
   [{prompt_tokens:6,completion_tokens:3},9],[{totalTokens:5,total_tokens:5},5],
   [{input_tokens:9,outputTokens:3},null],[{prompt_tokens:9},null],[{total_tokens:'30'},null],
   [{total_tokens:7,totalTokens:8},null],[{input_tokens:9,output_tokens:2,prompt_tokens:1,completion_tokens:2},null],
   [{get total_tokens(){throw Error('bad')}},null]])assert.equal(reportedTokens(usage),expected)
 const llm={async *stream(request){
   assert.deepEqual(request.tools,[]);assert.equal(request.messages.length,1)
   yield {type:'text-delta',text:'回答',usage:{total_tokens:900}}
   yield {type:'finish',reason:{kind:'stop',usage:{prompt_tokens:6,completion_tokens:3}}}
 }}
 await runHostModelText({llm,custom:{provider:'offline',model:'fixture'},prompt:'练习',onUsage:u=>journal.record({tokens:reportedTokens(u),admitted:true})})
 assert.equal(journal.usageHistory()[0].reportedTokens,9)
 await assert.rejects(runHostModelText({llm:{async *stream(){yield {type:'tool-call-delta'}}},
   custom:{provider:'offline',model:'fixture'},prompt:'练习'}),/已拒绝执行/)
})

test('only admitted final usage gaps carry bounded, non-sensitive reasons',async t=>{
 const {journal}=create(t)
 for(const kind of ['no-callback','absent','invalid','reported']){
  await journal.measureVision({route:{},expectedScope:'a'.repeat(16)},async({onUsage,probePhase})=>{
    probePhase('stream')
    if(kind!=='no-callback')onUsage(kind==='absent'?undefined:kind==='invalid'?{secret:'private'}:{total_tokens:8})
  })
 }
 journal.record({admitted:false,usageGap:'absent'})
 journal.record({admitted:true,usageGap:'secret'})
 const rows=journal.recent()
 assert.deepEqual(rows.map(r=>r.usageGap),['no-callback','absent','invalid',undefined,undefined,undefined])
 assert.equal(rows[3].totalTokens,8)
 assert.doesNotMatch(JSON.stringify(rows),/private|secret/)
})
