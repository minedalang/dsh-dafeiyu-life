import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

const read=path=>readFileSync(new URL(path,import.meta.url),'utf8')

test('Life 准入记录区分已批准但未消费与已经消费的证明',()=>{
  const admission=read('../lib/life-willingness-admission.mjs')
  assert.match(admission,/previous\.used===false/)
  assert.match(admission,/expiredUnusedApproval/)
  assert.match(admission,/function markUsed\(scope,token\)/)
  assert.match(admission,/claim\.used=true/)
  assert.match(admission,/allScopes===true/)
})

test('过期且未执行的本地证明先结算，再从内存表移除',()=>{
  const willingness=read('../lib/life-willingness.mjs')
  assert.match(willingness,/const started=p\.executionStarted===true/)
  assert.match(willingness,/if\(\(!started\|\|p\.sealedPrivateRead\)&&p\.admissionToken\)\{\s*try\{admission\.settle\(p\.scope,p\.admissionToken,\{verified:false,reason:started\?'not-sent':'unused-expired'\}\)\}/)
  assert.match(willingness,/options\?\.markUsed!==false/)
})

test('私信、评论、待办回访和视频分享发送路径均在提前退出时结算 Life 证明',()=>{
  const index=read('../index.js')
  assert.match(index,/const lifeProofSettler=proof=>/)
  assert.ok((index.match(/lifeProofSettler\(/g)||[]).length>=4)
  assert.match(index,/finally\{settleProof\('not-sent'\)\}/)
  assert.match(index,/catch\(e\)\{settleProof\('uncertain'\);throw e\}/)
})

test('视频评论预审只检查证明，最终发送前才标记证明已消费',()=>{
  const bridge=read('../lib/life-video-action-bridge.mjs')
  assert.match(bridge,/verify\(choice\.proof,'video_comment',undefined,\{markUsed:false\}\)/)
  assert.match(bridge,/verify\(pre\.proof,kind\)/)
})

test('Life 授权复核状态进入诊断，不再显示为模型生成失败',()=>{
  const comments=read('../lib/comment-interact.mjs')
  const ui=read('../lib/management-console.js')
  assert.match(comments,/life_authorization_review_required/)
  assert.match(ui,/life_authorization_review_required:'Life 授权账本需要复核/)
  assert.match(ui,/lifeWillingnessStatus\?\.admission/)
  const index=read('../index.js')
  assert.match(index,/lifeWillingnessStatus:lifeWillingness\?\.status\(\)\|\|null/)
  assert.match(ui,/admission.needsReview\?'Life 准入需人工核验（不自动解除）'/)
  assert.match(ui,/待 Life 决策[\s\S]{1,120}技术延期/)
})

test('dev118 original known or uncertain receipt remains retryable after ledger settlement failure',()=>{
 const index=read('../index.js'),source=index.slice(index.indexOf('  const settledUnsentLifeProofs=new WeakSet()'),index.indexOf('  let lifeVideoActionBridge = null'))
 for(const status of ['verified','uncertain','not-sent']){
  const calls=[];const actor={receipt:(_proof,value)=>{calls.push({...value});return {ok:calls.length>1}}}
  const settle=new Function('lifeWillingness',source+';return lifeProofSettler') (actor)({id:'fixture'})
  assert.equal(settle(status,'receipt-id').ok,false)
  assert.equal(settle('not-sent').ok,true)
  assert.deepEqual(calls,[{status,receiptId:'receipt-id'},{status,receiptId:'receipt-id'}])
  assert.equal(settle('not-sent').skipped,true);assert.equal(calls.length,2)
 }
})


test('RC4 already settled unused proof is recognized across sender and outer DM callback, failed settlement is not',()=>{
 const index=read('../index.js'),source=index.slice(index.indexOf('  const settledUnsentLifeProofs=new WeakSet()'),index.indexOf('  let lifeVideoActionBridge = null'))
 const callback=index.match(/onUnsentLifeDecision:(proof=>settledUnsentLifeProofs[^\n]+),/)[1]
 const calls=[];const actor={receipt:(proof,value)=>{calls.push({proof,value});return {ok:calls.length>1}}}
 const {settler,outer}=new Function('lifeWillingness',source+';return {settler:lifeProofSettler,outer:'+callback+'}') (actor)
 const proof={id:'unused'};assert.equal(settler(proof)('not-sent').ok,false)
 assert.equal(outer(proof).ok,true);assert.equal(outer(proof).skipped,true);assert.equal(calls.length,2)
 const other={id:'other'};assert.equal(settler(other)('verified','r1').ok,true);assert.equal(settler(other)('verified','r2').ok,true);assert.equal(calls.length,4)
})
