import test from 'node:test'
import assert from 'node:assert/strict'
import {createBrowserReceiveLedger} from '../tools/dev13-browser-receive-ledger.mjs'
const dmUrl='https://api.vc.bilibili.com/session_svr/v1/session_svr/single_unread'
const socialUrl='https://api.vc.bilibili.com/x/im/web/msgfeed/unread'
const dm=n=>({follow_unread:n,unfollow_unread:0,dustbin_unread:0,private:'DO_NOT_LOG'})
const social=(reply,at)=>({reply,at,recv_reply:reply+at,like:0,private:'DO_NOT_LOG'})
function fixture(){
 const calls=[],rows=[];let clock=1000
 const receiver=createBrowserReceiveLedger({send:x=>calls.push(x),emit:x=>rows.push(x),now:()=>++clock})
 const complete=(requestId,url,opts={})=>{
  receiver.event('Network.requestWillBeSent',{requestId,documentURL:opts.documentURL??'https://message.bilibili.com/',request:{url,method:opts.method??'GET',headers:{Cookie:'DO_NOT_LOG'}}})
  receiver.event('Network.responseReceived',{requestId,response:{url:opts.responseURL??url,status:opts.status??200}})
  receiver.event('Network.loadingFinished',{requestId})
  return calls.at(-1)?.id
 }
 const respond=(id,data,code=0)=>receiver.response({id,result:{body:JSON.stringify({code,data}),base64Encoded:false}})
 return {receiver,calls,rows,complete,respond}
}
test('browser counters update original isolated ledger; baseline distinct from increase; no content or real identity',()=>{
 const f=fixture();try{
  f.respond(f.complete('a',dmUrl),dm(0));f.respond(f.complete('b',socialUrl),social(0,0))
  f.respond(f.complete('c',dmUrl),dm(2));f.respond(f.complete('d',socialUrl),social(1,0));f.respond(f.complete('e',socialUrl),social(1,1))
  f.respond(f.complete('f',socialUrl),social(1,1))
  assert.deepEqual(f.rows.map(x=>[x.lane,x.first,x.changed??x.increased]),[['dm',true,true],['social',true,['replies','mentions']],['dm',false,true],['social',false,['replies']],['social',false,['mentions']],['social',false,[]]])
  const status=f.receiver.status();assert.equal(status.applied,6);assert.equal(status.dm.snapshot.followUnread,2);assert.equal(status.dm.pending,true);assert.equal(status.dm.bootstrapped,false);assert.deepEqual(status.social.pendingCategories,['replies','mentions']);assert.doesNotMatch(JSON.stringify([status,f.rows]),/DO_NOT_LOG|scope|accountTag/)
  assert.ok(f.calls.every(x=>x.method==='Network.getResponseBody'))
 }finally{f.receiver.close()}
})
test('no requests for frames, private bodies, other pages, non-GET or failed HTTP; errors do not create counts',()=>{
 const f=fixture();try{
  f.receiver.event('Network.webSocketFrameReceived',{response:{payloadData:'DO_NOT_LOG'}})
  f.complete('private','https://api.vc.bilibili.com/session_svr/v1/session_svr/get_sessions');f.complete('foreign',dmUrl,{documentURL:'https://example.org/'});f.complete('post',dmUrl,{method:'POST'});f.complete('http',dmUrl,{status:403});f.complete('redirect',dmUrl,{responseURL:'https://example.org/'})
  assert.equal(f.calls.length,0)
  f.respond(f.complete('denied',dmUrl),dm(2),-509);f.respond(f.complete('invalid',dmUrl),{foo:'DO_NOT_LOG'})
  assert.equal(f.receiver.status().applied,0);assert.equal(f.receiver.status().dm.snapshot,null);assert.equal(f.receiver.status().rejected,4);assert.doesNotMatch(JSON.stringify(f.rows),/DO_NOT_LOG/)
 }finally{f.receiver.close()}
})
test('late completed response cannot overwrite newer count; malformed CDP body is not success',()=>{
 const f=fixture();try{
  const old=f.complete('old',dmUrl),fresh=f.complete('new',dmUrl);f.respond(fresh,dm(3));f.respond(old,dm(1))
  f.receiver.response({id:f.complete('broken',dmUrl),error:{message:'DO_NOT_LOG'}})
  assert.equal(f.receiver.status().applied,1);assert.equal(f.receiver.status().dm.snapshot.followUnread,3);assert.equal(f.receiver.status().rejected,1);assert.doesNotMatch(JSON.stringify(f.rows),/DO_NOT_LOG/)
 }finally{f.receiver.close()}
})
