// Two invocations of this fixture represent two actual host lifetimes.
// All network replies are offline, but apply(), routes and persistent state are real.
import assert from 'node:assert/strict'
import {readFileSync,existsSync} from 'node:fs'
import {join} from 'node:path'
import {Readable} from 'node:stream'
import {apply} from '../../index.js'

const [home,phase]=process.argv.slice(2)
assert.ok(home)
assert.ok(['confirm','review'].includes(phase))
const stateDir=join(home,'bili-duty')
const originalFetch=globalThis.fetch;let handler,cleanups=[],navCalls=0
const uid='10001'
globalThis.fetch=async url=>{
  const path=String(url)
  if(path.startsWith('https://passport.bilibili.com/x/passport-login/web/qrcode/poll?'))return {
    headers:{getSetCookie:()=>['SESSDATA=fixture-session; Path=/','bili_jct=fixture-jct; Path=/','DedeUserID='+uid+'; Path=/','buvid3=fixture-buvid; Path=/']},json:async()=>({data:{code:0}})}
  if(path==='https://api.bilibili.com/x/web-interface/nav'){navCalls++;return {ok:true,json:async()=>({code:0,data:{isLogin:true,mid:Number(uid),uname:'fixture'}})}}
  throw Error('offline fixture: unexpected fetch')
}
const start=()=>apply({get:k=>k==='dshHomePath'?(...p)=>join(home,...p):undefined,agents:{list:()=>[]},logger:{info(){},warn(){}},tools:{register(){}},connection:{requestRejection(){},admit(){return {peer:{principal:{kind:'owner'}}}}},webServer:{register(x){handler=x.handler;return {dispose(){}}}},effect:f=>{const r=f();if(typeof r==='function')cleanups.push(r);else if(r?.dispose)cleanups.push(()=>r.dispose());return r},settings:{describe(){return []}}},{})
const stop=async()=>{const results=await Promise.allSettled(cleanups.reverse().map(fn=>{try{return fn()}catch(e){return Promise.reject(e)}}));cleanups=[];return results}
const call=async(method,path,body,origin='http://127.0.0.1:8011')=>{
  const req=Readable.from(body?[Buffer.from(JSON.stringify(body))]:[]);req.method=method;req.url='/api/bili-duty/'+path;req.headers={host:'127.0.0.1:8011',origin}
  let status=200,payload='';await handler(req,{writeHead(x){status=x},end(x){payload=String(x||'')}});return {status,data:JSON.parse(payload)}
}
try{
  start()
  assert.equal(JSON.parse(readFileSync(join(home,'bili-duty.instance.lock'),'utf8')).pid,process.pid)
  console.log('fixture-host-pid:'+process.pid)
  if(phase==='confirm'){
    assert.equal((await call('GET','account/status')).data.reason,'unbound')
    assert.equal((await call('POST','onboarding/bili/verify',{})).status,400)
    const staged=await call('POST','login/poll',{key:'fixture'})
    assert.equal(staged.status,200);assert.equal(staged.data.state,'staged');assert.equal(staged.data.pendingUid,uid)
    assert.equal((await call('GET','account/status')).data.activeUid,'');assert.equal(navCalls,0)
    assert.equal((await call('POST','account/confirm',{uid},'https://outside.invalid')).status,403)
    assert.notEqual((await call('POST','account/confirm',{uid:'20002'})).status,200);assert.equal(navCalls,0)
    const confirmed=await call('POST','account/confirm',{uid});assert.equal(confirmed.status,200);assert.equal(confirmed.data.verifiedUid,uid);assert.equal(navCalls,1)
    assert.equal((await call('GET','account/status')).data.reason,'restart-required')
    assert.notEqual((await call('POST','account/resume',{uid})).status,200)
  }else{
    assert.equal(navCalls,0)
    assert.equal((await call('GET','account/status')).data.reason,'review-required')
    assert.equal((await call('POST','onboarding/bili/verify',{})).status,400)
    assert.notEqual((await call('POST','account/resume',{uid:'20002'})).status,200);assert.equal(navCalls,0)
    assert.equal((await call('POST','account/resume',{uid})).data.blocked,false)
    assert.equal((await call('GET','account/status')).data.reason,'ready')
    const verified=await call('POST','onboarding/bili/verify',{});assert.equal(verified.status,200);assert.equal(verified.data.biliVerified,true);assert.equal(navCalls,1)
    assert.equal((await call('GET','onboarding/status')).data.biliVerified,true)
    assert.equal((await call('POST','onboarding/complete',{skipped:[]})).status,400,'headless model still required')
    assert.equal((await call('GET','life-memory/status')).status,423,'unfinished setup cannot access business APIs')
    const ledger=JSON.parse(readFileSync(join(stateDir,'account-binding.json'),'utf8'));assert.equal(ledger.activeUid,uid);assert.equal(ledger.accounts.length,1)
  }
}finally{const results=await stop();globalThis.fetch=originalFetch;assert.ok(results.some(x=>x.status==='fulfilled'&&x.value?.released===true));assert.equal(existsSync(join(home,'bili-duty.instance.lock')),false)}
