import test from 'node:test'
import assert from 'node:assert/strict'
import {replayBrowserReadAdmission} from '../tools/dev13-browser-budget-replay.mjs'
const dm='https://api.vc.bilibili.com/session_svr/v1/session_svr/single_unread?private=DO_NOT_LOG'
const social='https://api.vc.bilibili.com/x/im/web/msgfeed/unread'
const list='https://api.vc.bilibili.com/session_svr/v1/session_svr/get_sessions'
const start=Date.parse('2026-12-05T08:00:00Z')
const row=(url,seconds,method='GET')=>({startedDateTime:new Date(start+seconds*1000).toISOString(),request:{url,method,headers:[{name:'Cookie',value:'DO_NOT_LOG'}]},response:{content:{text:'DO_NOT_LOG'}}})
test('offline replay uses actual default shared intervals with sorted request times, no HAR secrets or responses',async()=>{
 const entries=[row(dm,300),row(dm,5),row(dm,0),row(social,2),row(social,3),row(list,1),row(list,4),row(dm,1,'POST'),row('https://example.invalid/DO_NOT_LOG',2),{request:{url:dm,method:'GET'}}]
 const result=await replayBrowserReadAdmission({log:{entries}})
 assert.equal(result.knownTimedGetCount,7);assert.equal(result.admitted,4);assert.equal(result.deferred,3);assert.equal(result.ignored,2);assert.equal(result.missingTime,1)
 assert.deepEqual(result.byKind,{'dm-unread':{admitted:2,deferred:1},'dm-list':{admitted:1,deferred:1},'social-unread':{admitted:1,deferred:1}})
 assert.deepEqual(result.reasons,{'social-unread-interval':1,'dm-list-interval':1,'dm-unread-interval':1});assert.doesNotMatch(JSON.stringify(result),/DO_NOT_LOG|example\.invalid/)
})
test('empty or unrecognized traces do not manufacture admission and separate invocations never share a budget',async()=>{
 const empty=await replayBrowserReadAdmission({log:{entries:[]}});assert.equal(empty.admitted,0);assert.equal(empty.deferred,0)
 const har={log:{entries:[row(dm,0)]}};assert.equal((await replayBrowserReadAdmission(har)).admitted,1);assert.equal((await replayBrowserReadAdmission(har)).admitted,1)
 await assert.rejects(replayBrowserReadAdmission({}),/invalid-har/)
})
