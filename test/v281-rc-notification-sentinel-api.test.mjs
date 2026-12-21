import test from 'node:test'
import assert from 'node:assert/strict'
import {readPrivateUnreadCounts,readInteractionUnreadCounts,listSessions,fetchMsgs} from '../lib/dm.mjs'

const cred={sessdata:'session-token',bili_jct:'csrf-token',buvid3:'buvid-token',dedeuserid:'12345'}
function budgetSpy(){
  const calls=[]
  return {calls,acquire:kind=>calls.push(['acquire',kind]),noteSuccess:kind=>calls.push(['success',kind]),
    noteError:(error,kind)=>calls.push(['error',kind,String(error?.message||error)]),schedule:(_kind,task)=>task()}
}
async function withFetch(handler,fn){
  const old=globalThis.fetch;globalThis.fetch=handler
  try{return await fn()}finally{globalThis.fetch=old}
}
const response=(data,{status=200}={})=>({status,json:async()=>data})

test('私信哨兵只读取 single_unread 计数并标准化所有支持字段',async()=>{
  const budget=budgetSpy();let requested=''
  const result=await withFetch(async(url,options)=>{requested=String(url);assert.match(options.headers.Cookie,/SESSDATA=session-token/)
    return response({code:0,data:{follow_unread:2,unfollow_unread:1,dustbin_unread:0,unfollow_push_msg:3,dustbin_push_msg:2,
      biz_msg_follow_unread:4,biz_msg_unfollow_unread:5,custom_unread:6}})},
    ()=>readPrivateUnreadCounts(cred,{readBudget:budget}))
  assert.match(requested,/session_svr\/single_unread/)
  assert.deepEqual(result,{followUnread:2,unfollowUnread:1,dustbinUnread:0,unfollowPushUnread:3,dustbinPushUnread:2,
    bizFollowUnread:4,bizUnfollowUnread:5,customUnread:6})
  assert.deepEqual(budget.calls.map(x=>x.slice(0,2)),[['acquire','dm-unread'],['success','dm-unread']])
})

test('互动哨兵兼容拆分 reply/at 与新版 recv_reply 聚合字段',async()=>{
  const budget=budgetSpy();let calls=0
  const results=[
    {code:0,data:{reply:2,at:3,like:4,recv_reply:5,recv_like:4}},
    {code:0,data:{recv_reply:7,recv_like:8}},
  ]
  await withFetch(async url=>{calls++;assert.match(String(url),/x\/im\/web\/msgfeed\/unread/);return response(results[calls-1])},async()=>{
    assert.deepEqual(await readInteractionUnreadCounts(cred,{readBudget:budget}),
      {mode:'split',replyCount:2,atCount:3,replyAtTotal:5,likeCount:4})
    assert.deepEqual(await readInteractionUnreadCounts(cred,{readBudget:budget}),
      {mode:'combined',replyCount:null,atCount:null,replyAtTotal:7,likeCount:8})
  })
  assert.equal(calls,2)
})

test('哨兵结构异常或 HTTP 200/-509 不会被解释为未读数为零',async()=>{
  const budget=budgetSpy()
  await withFetch(async()=>response({code:0,data:{unexpected:'shape'}}),async()=>{
    await assert.rejects(()=>readPrivateUnreadCounts(cred,{readBudget:budget}),/缺少必要分类字段/)
  })
  await withFetch(async()=>response({code:-509,message:'请求过于频繁',data:null}),async()=>{
    await assert.rejects(()=>readInteractionUnreadCounts(cred,{readBudget:budget}),/code=-509/)
  })
  assert.ok(budget.calls.some(x=>x[0]==='error'&&x[1]==='social-unread'))
  assert.equal(budget.calls.some(x=>x[0]==='success'&&x[1]==='dm-unread'),false,'结构异常不应推进成功恢复观察')
})

test('计数哨兵遇到瞬时网络错误不进行 450ms 快速重试，避免重试被自身最小间隔挡回',async()=>{
  const budget=budgetSpy();let calls=0
  await withFetch(async()=>{calls++;throw Object.assign(new Error('ECONNRESET'),{code:'ECONNRESET'})},async()=>{
    await assert.rejects(()=>readPrivateUnreadCounts(cred,{readBudget:budget}),/私信接口网络请求失败/)
  })
  assert.equal(calls,1)
  assert.equal(budget.calls.filter(x=>x[0]==='acquire'&&x[1]==='dm-unread').length,1)
})

// All existing authenticated discovery readers share the same actual dispatch
// guard, not only the explicit owner conversation path.
test('notification and DM readers stop queued, revoked and stale successful reads without recording a success',async()=>{
  const cases=[
    ['dm-unread',opts=>readPrivateUnreadCounts(cred,opts),{follow_unread:1,unfollow_unread:0,dustbin_unread:0}],
    ['social-unread',opts=>readInteractionUnreadCounts(cred,opts),{reply:1,at:0}],
    ['dm-list',opts=>listSessions(cred,opts),{session_list:[],has_more:0}],
    ['dm-messages',opts=>fetchMsgs(cred,42,10,opts),{messages:[]}],
  ]
  for(const [kind,read,data] of cases){
    for(const phase of ['queue','acquire','response','live']){
      let current=true,calls=0
      const budget=budgetSpy(),acquire=budget.acquire
      budget.schedule=async(_kind,task)=>{if(phase==='queue')current=false;return task()}
      budget.acquire=k=>{acquire(k);if(phase==='acquire')current=false}
      await withFetch(async()=>{calls++;return {status:200,json:async()=>{if(phase==='response')current=false;return {code:0,data}}}},async()=>{
        const result=()=>read({readBudget:budget,isCurrent:()=>current})
        if(phase==='live')await result()
        else await assert.rejects(result,/session-or-account-not-current/,kind+':'+phase)
      })
      assert.equal(calls,['queue','acquire'].includes(phase)?0:1,kind+':'+phase)
      assert.deepEqual(budget.calls.filter(x=>x[0]==='success'),phase==='live'?[['success',kind]]:[])
      assert.equal(budget.calls.filter(x=>x[0]==='acquire').length,phase==='queue'?0:1)
      assert.equal(budget.calls.filter(x=>x[0]==='error').length,0)
    }
  }
})

test('an actual platform throttle remains recorded even if the original read scope expires in flight',async()=>{
  let current=true;const budget=budgetSpy()
  await withFetch(async()=>({status:200,json:async()=>{current=false;return {code:-509,data:null}}}),async()=>{
    await assert.rejects(()=>readPrivateUnreadCounts(cred,{readBudget:budget,isCurrent:()=>current}),/code=-509/)
  })
  assert.ok(budget.calls.some(x=>x[0]==='error'&&x[1]==='dm-unread'))
  assert.equal(budget.calls.some(x=>x[0]==='success'),false)
})

test('DM discovery accepts an explicit empty list but does not clear obligations for missing list data',async()=>{
 for(const data of [{},{unexpected:[]},{session_list:{}},{session_list:0}]){
  const budget=budgetSpy()
  await withFetch(async()=>response({code:0,data}),()=>assert.rejects(()=>listSessions(cred,{readBudget:budget}),/结构不完整/))
  assert.deepEqual(budget.calls.filter(x=>x[0]==='success'),[])
 }
 for(const session_list of [null,[]]){
  const budget=budgetSpy()
  await withFetch(async()=>response({code:0,data:{session_list,has_more:0}}),async()=>assert.deepEqual(await listSessions(cred,{readBudget:budget}),[]))
  assert.deepEqual(budget.calls.filter(x=>x[0]==='success'),[['success','dm-list']])
 }
})

test('full DM discovery refuses malformed contact identities and missing unread before cursor success',async()=>{
 for(const s of [{talker_id:0,unread_count:0},{talker_id:42},{talker_id:42,unread_count:-1}]){
  const budget=budgetSpy()
  await withFetch(async()=>response({code:0,data:{session_list:[s]}}),()=>assert.rejects(()=>listSessions(cred,{readBudget:budget}),/结构不完整/))
  assert.deepEqual(budget.calls.filter(x=>x[0]==='success'),[])
 }
})
