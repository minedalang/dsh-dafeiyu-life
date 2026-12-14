import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createLifeWillingness} from '../lib/life-willingness.mjs'
const S='a'.repeat(16)
function setup(t,{choose='q1_reply_comment',action='act',clock=1_800_000_000_000,cooldown=0}={}){
  const dir=mkdtempSync(join(tmpdir(),'life-rc10-opportunities-'))
  t.after(()=>rmSync(dir,{force:true,recursive:true}))
  let tag=S,now=clock,calls=0,prompts=[]
  const will=createLifeWillingness({dataDir:dir,getAccountTag:()=>tag,now:()=>now,enabled:()=>true,
    beginTrace:()=>({step(){},finish(){}}),getContext:()=>({voice:'同一条鱼的生活',world:{mood:'平和'}}),
    invokeModel:async prompt=>{prompts.push(prompt);calls++;return JSON.stringify({action,candidateId:choose,reason:'这轮自主考虑'})},
    opportunityWindowMs:15,crossChannelCooldownMs:cooldown})
  return {will,advance:n=>now+=n,tag:x=>tag=x,calls:()=>calls,prompts}
}
const offer=(id,kind,sourceKey)=>({trigger:kind,sourceKey,candidates:[{id,kind,label:kind==='comment_reply'?'回应一条公开评论':'回应一条私信'}]})
test('simultaneous DM and comment compete for ONE Life model choice; other source defers',async t=>{
  const x=setup(t)
  const [dm,comment]=await Promise.all([
    x.will.decide(offer('reply_dm','dm_reply','verified-dm:123')),
    x.will.decide(offer('reply_comment','comment_reply','verified-comment:456')),
  ])
  assert.equal(x.calls(),1)
  assert.equal(dm.action,'defer');assert.equal(dm.reason,'another-life-opportunity-chosen')
  assert.equal(comment.ok,true);assert.equal(comment.candidateId,'reply_comment')
  assert.equal(x.will.verify(comment.proof,'comment_reply').ok,false, 'legacy unsealed Life choices must not authorize public replies')
  assert.equal(x.will.verify(comment.proof,'dm_reply').ok,false)
  assert.equal(x.prompts.length,1)
  assert.match(x.prompts[0],/这轮候选：.*q0_reply_dm.*q1_reply_comment/)
  assert.ok(!x.prompts[0].includes('verified-dm:123'))
})
test('concurrent chosen action uses cross-channel rest only after receipt',async t=>{
  const x=setup(t,{choose:'reply_dm',cooldown:30000})
  const first=await x.will.decide(offer('reply_dm','dm_reply','verified-dm:100'))
  assert.equal(first.ok,true)
  x.will.receipt(first.proof,{status:'verified'})
  const rest=await x.will.decide(offer('reply_comment','comment_reply','verified-comment:200'))
  assert.equal(rest.action,'defer');assert.equal(rest.reason,'life-cross-channel-rest')
  assert.equal(x.calls(),1)
  x.advance(30_001)
  const next=await x.will.decide(offer('reply_dm','dm_reply','verified-dm:101'))
  assert.equal(next.ok,true);assert.equal(x.calls(),2)
})
test('unverified completion does not record success or free a retry',async t=>{
  const x=setup(t,{choose:'reply_dm',cooldown:30000})
  const first=await x.will.decide(offer('reply_dm','dm_reply','verified-dm:100'))
  x.will.receipt(first.proof,{status:'accepted-unverified'})
  assert.equal(x.will.verify(first.proof,'dm_reply').ok,false)
  const next=await x.will.decide(offer('reply_dm','dm_reply','verified-dm:101'))
  assert.equal(next.ok,true)
})
test('changing account between batched offers never grants any proof',async t=>{
  const x=setup(t)
  const promise=x.will.decide(offer('reply_dm','dm_reply','verified-dm:100'))
  x.tag('b'.repeat(16))
  const result=await promise
  assert.equal(result.ok,false)
  assert.equal(x.calls(),0)
})

test('nine same-window opportunities produce at most one model choice and one approval',async t=>{
  const x=setup(t,{choose:'q1_reply_1'})
  const offers=Array.from({length:9},(_,i)=>offer('reply_'+i,'dm_reply','verified-dm:burst:'+i))
  const results=await Promise.all(offers.map(row=>x.will.decide(row)))
  assert.equal(x.calls(),1)
  assert.equal(results.filter(row=>row.ok).length,1)
  assert.equal(results[8].action,'defer')
  assert.equal(results[8].reason,'life-opportunity-window-full')
})
test('slow model keeps overlapping windows from producing a second Life approval',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'life-rc10-overlap-'))
  t.after(()=>rmSync(dir,{force:true,recursive:true}))
  let calls=0
  const will=createLifeWillingness({dataDir:dir,getAccountTag:()=>S,enabled:()=>true,
    beginTrace:()=>({step(){},finish(){}}),getContext:()=>({voice:'同一条鱼',world:{}}),
    invokeModel:async()=>{calls++;await new Promise(resolve=>setTimeout(resolve,70))
      return JSON.stringify({action:'act',candidateId:'reply_dm',reason:'有想法'})},
    opportunityWindowMs:10,crossChannelCooldownMs:30000})
  const first=will.decide(offer('reply_dm','dm_reply','verified-dm:first'))
  await new Promise(resolve=>setTimeout(resolve,25))
  const second=await will.decide(offer('reply_comment','comment_reply','verified-comment:second'))
  const selected=await first
  assert.equal(calls,1)
  assert.equal(second.action,'defer')
  assert.equal(second.reason,'life-choice-in-progress')
  assert.equal(selected.ok,true)
  assert.equal(will.verify(selected.proof,'dm_reply').ok,false, 'unsealed legacy proof cannot authorize a DM')
  assert.equal((await will.decide(offer('reply_comment','comment_reply','verified-comment:third'))).action,'defer')
  will.receipt(selected.proof,{status:'uncertain'})
  assert.equal((await will.decide(offer('reply_dm','dm_reply','verified-dm:fourth'))).ok,true)
  assert.equal(calls,2)
})

test('dev118 batched video choices retain their verified evidence without another recipient private hint',async t=>{
 const x=setup(t,{choose:'q1_focus'})
 const a={...offer('reply_dm','dm_reply','verified-dm:private'),scene:'dm',uid:'42',hint:'PRIVATE_DEV118_HINT',evidence:{socialReply:{incoming:'PRIVATE_DEV118_INCOMING',draftMessages:['PRIVATE_DEV118_DRAFT']},candidateEvidence:{note:'PRIVATE_DEV118_EVIDENCE'}}}
 const b={...offer('focus','explore_video','verified-video:focus'),scene:'main',evidence:{candidateEvidence:{source:'verified-preview-overview',bvid:'BV1234567890',windows:{focus:{atSeconds:140.5,windowSeconds:[138,144],visualModelHypothesis:'UNVERIFIED_CUE'},other:{atSeconds:999}}}}}
 const [dm,video]=await Promise.all([x.will.decide(a),x.will.decide(b)])
 assert.equal(video.ok,true);assert.equal(dm.ok,false);assert.equal(x.calls(),1)
 assert.match(x.prompts[0],/BV1234567890/);assert.match(x.prompts[0],/140\.5/);assert.match(x.prompts[0],/UNVERIFIED_CUE/)
 assert.doesNotMatch(x.prompts[0],/PRIVATE_DEV118|999/)
 assert.equal(x.will.receipt(video.proof,{status:'not-sent'}).ok,true)
})

test('dev118 same-window candidate with expired scene cannot authorize grouped action',async t=>{
 const x=setup(t);const a={...offer('reply_dm','dm_reply','verified-dm:stale'),isCurrent:()=>false}
 const b=offer('reply_comment','comment_reply','verified-comment:still-live')
 const results=await Promise.all([x.will.decide(a),x.will.decide(b)])
 assert.equal(x.calls(),0);assert.ok(results.every(v=>v.ok===false));assert.equal(x.will.status().admission.held,false)
})


test('待办回访的同对象经历只供本轮独立考虑，不进入混合候选语境',async t=>{
 const x=setup(t,{choose:'q1_focus'})
 const a={...offer('followup','followup','verified-todo:private'),scene:'todo-followup',uid:'42',
  evidence:{todoFollowup:{subject:'PRIVATE_TODO_ORIGINAL',liveExperience:['PRIVATE_TODO_MEMORY'],verifiedCompletionCount:1}}}
 const b={...offer('focus','explore_video','verified-video:focus'),scene:'main',evidence:{candidateEvidence:{bvid:'BV1234567890'}}}
 const [todo,video]=await Promise.all([x.will.decide(a),x.will.decide(b)])
 assert.equal(video.ok,true);assert.equal(todo.ok,false);assert.equal(x.calls(),1)
 assert.doesNotMatch(x.prompts[0],/PRIVATE_TODO/);assert.match(x.prompts[0],/BV1234567890/);assert.match(x.prompts[0],/已核验完成数：1/)
 assert.equal(x.will.receipt(video.proof,{status:'not-sent'}).ok,true)
})

for(const action of ['skip','defer'])test('跨场景统一决定不行动不等于逐个拒绝回访：'+action,async t=>{
 const x=setup(t,{action});const a={...offer('followup','followup','verified-todo:private'),scene:'todo-followup',uid:'42',evidence:{todoFollowup:{subject:'PRIVATE_TODO',verifiedCompletionCount:1}}};const b=offer('focus','explore_video','verified-video:focus');const [todo,other]=await Promise.all([x.will.decide(a),x.will.decide(b)]);assert.equal(x.calls(),1);assert.equal(todo.action,'defer');assert.equal(todo.reason,'life-group-no-action');assert.notEqual(todo.voluntary,true);assert.equal(todo.proof,null);assert.equal(other.action,action);assert.doesNotMatch(x.prompts[0],/PRIVATE_TODO/)
})
