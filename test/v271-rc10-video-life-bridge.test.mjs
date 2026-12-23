import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {createLifeVideoActionBridge} from '../lib/life-video-action-bridge.mjs'
const S='a'.repeat(16),U='1234567',BV='BV1abcde1234'
function fixture(t,{choose=true}={}){
  let uid=U,tag=S,enabled=true,called=0,receipt=[]
  const bridge=createLifeVideoActionBridge({getAccountUid:()=>uid,getAccountTag:()=>tag,enabled:()=>enabled,
    choose:async options=>{called++;return choose?{ok:true,proof:{id:'random-id',scope:tag,kind:options.candidates[0].kind}}:{ok:false}},
    verify:proof=>({ok:!!proof?.id}),receipt:(proof,result)=>receipt.push(result.status)})
  t.after(()=>bridge.stop())
  async function post(route,body,auth=true){const env=bridge.env(),response=await fetch(env.BILI_LIFE_ACTION_URL+route,{method:'POST',
    headers:{authorization:'Bearer '+(auth?env.BILI_LIFE_ACTION_TOKEN:'invalid'),'content-type':'application/json'},body:JSON.stringify(body)})
    return {status:response.status,...await response.json()}}
  return {bridge,post,receipt,called:()=>called,uid:x=>uid=x,tag:x=>tag=x,enabled:x=>enabled=x}
}
test('video Agent needs one Life approval for each write and reports outcome as UNVERIFIED',async t=>{
  const x=fixture(t);await x.bridge.start()
  const grant=await x.post('/life-action',{tool:'bili_video_like',target:BV,uid:U,reason:'真心喜欢'})
  assert.equal(grant.ok,true);assert.equal(x.called(),1)
  const result=await x.post('/life-action-result',{grant:grant.grant,uid:U,ok:true})
  assert.equal(result.status,'accepted-unverified');assert.deepEqual(x.receipt,['accepted-unverified'])
  assert.equal((await x.post('/life-action-result',{grant:grant.grant,uid:U,ok:true})).ok,false)
})
test('reject wrong token, foreign account, invented action, invalid targets before model',async t=>{
  const x=fixture(t);await x.bridge.start()
  for(const body of [
    {tool:'bili_video_like',target:BV,uid:'other'},
    {tool:'bili_video_like',target:'https://untrusted',uid:U},
    {tool:'bili_send_message',target:BV,uid:U},
  ])assert.equal((await x.post('/life-action',body)).ok,false)
  assert.equal((await x.post('/life-action',{tool:'bili_video_like',target:BV,uid:U},false)).status,403)
  assert.equal(x.called(),0)
})
test('Life decline and account switch cannot grant a video write',async t=>{
  const a=fixture(t,{choose:false});await a.bridge.start()
  assert.equal((await a.post('/life-action',{tool:'bili_video_collect',target:BV,uid:U})).ok,false)
  const b=fixture(t);await b.bridge.start()
  const grant=await b.post('/life-action',{tool:'bili_follow_creator',target:BV,uid:U})
  assert.equal(grant.ok,true)
  b.tag('b'.repeat(16))
  assert.equal((await b.post('/life-action-result',{grant:grant.grant,uid:U,ok:true})).ok,false)
})
test('paused Life cannot create approvals even for a valid source',async t=>{
  const x=fixture(t);await x.bridge.start();x.enabled(false)
  assert.equal((await x.post('/life-action',{tool:'bili_unfollow_creator',target:'778899',uid:U})).ok,false)
  assert.equal(x.called(),0)
})

// Real loopback grant and the real one-shot Python runner, authorization
// decorator and SQLite ledger. Credentials, proof verification, platform
// guard and sender are isolated fixtures, not a real Bilibili session.
for(const quotaRace of [false,true])test(quotaRace?'native comment final quota race settles not-sent via the real loopback; ticket stays one-shot':'native comment ticket settles the old pending ledger before an uncertain send; ticket replay is denied',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'life-native-comment-'))
 t.after(()=>rmSync(dir,{recursive:true,force:true}))
 const x=fixture(t);await x.bridge.start()
 const text='合成测试中的公开评论',proof={id:'fixture-proof',expiresAt:Date.now()+60_000}
 const intent=x.bridge.registerTrustedIntent({proof,kind:'video_comment',target:BV,commentText:text,uid:U,scope:S})
 assert.equal(intent.ok,true)
 const source=fileURLToPath(new URL('../vendor/bilibili-mcp/mcp_server.py',import.meta.url))
 const runner=fileURLToPath(new URL('../lib/life-continuation-write.py',import.meta.url))
 const reader=fileURLToPath(new URL('../lib/video-owned-ledger-read.py',import.meta.url))
 writeFileSync(join(dir,'bili_credential.json'),'{}')
 writeFileSync(join(dir,'mcp_server.py'),`import ast, asyncio, inspect, json, os, re, sqlite3, urllib.request, urllib.error, uuid
from contextlib import closing
from pathlib import Path
from datetime import datetime
from functools import wraps
from contextvars import ContextVar
_EXACT_VIDEO_WRITE=ContextVar('exact',default=None)
from types import SimpleNamespace
_DUTY_HOME=Path(os.environ['BILI_DUTY_HOME'])
_ACTION_DB_NAME='video-actions.sqlite3'
_ALLOWED={'bili_reply'}
_LIFE_VIDEO_WRITES={'bili_reply'}
_LIFE_WRITE_LAST_STATUS=''
mcp=SimpleNamespace(tool=lambda:lambda f:f)
def _guard(name):return ''
def get_cred():return SimpleNamespace(dedeuserid='${U}')
names={'_native_exact_detail','_check_native_exact_write','tool','_life_video_request','_life_video_authorize','_life_video_result','_settle_native_comment_review','_action_conn','_current_account_uid','_record_owned_selection','_set_comment_review_state','_comment_review_state','_is_unposted_comment_quota_result','_comment_quota_cooldown','_comment_quota_check','_reserve_comment_quota','_comment_quota_preflight'}
functions=[n for n in ast.parse(Path(os.environ['FIXTURE_MCP_SOURCE']).read_text(encoding='utf8')).body if isinstance(n,(ast.FunctionDef,ast.AsyncFunctionDef)) and n.name in names]
exec(compile(ast.Module(body=functions,type_ignores=[]),'<production-wrapper>','exec'),globals())
if _record_owned_selection('${BV}'):_set_comment_review_state('${BV}','pending')
@tool()
async def bili_reply(bvid,text,rpid=0,root=0,should_mention=False,mention_mode='off',sync_to_dynamic=False):
    if os.environ.get('FIXTURE_QUOTA_RACE')=='1':
        assert _reserve_comment_quota()[0] # competing writer consumes final slot
        ok,error=_reserve_comment_quota()
        assert not ok
        return json.dumps({'success':False,'notAttempted':True,'platformAttempted':False,'reason':'comment-quota-not-reserved','error':error})
    with (_DUTY_HOME/'simulated-send.log').open('a',encoding='utf8') as f:f.write(_comment_review_state(bvid)+'\\n')
    raise TimeoutError('offline simulated platform uncertainty')
`)
 const python=process.env.DSH_PYTHON||'python',run=promisify(execFile)
 const env={...process.env,...x.bridge.env(),FIXTURE_MCP_SOURCE:source,BILI_DUTY_HOME:dir,
   BILI_LIFE_CONTINUATION_RUNNER:'1',BILI_LIFE_EXPECT_UID:U,BILI_JS_MCP_ADAPTER:'0',
   BILI_MCP_TOOLS:'bili_reply',BILI_LIFE_PREAPPROVED_TICKET:intent.ticket,FIXTURE_QUOTA_RACE:quotaRace?'1':'0',BILI_COMMENT_DAILY_LIMIT:'1'}
 const payload=JSON.stringify({action:'comment_video',bvid:BV,reason:'合成测试里的独立评论意愿',text})
 const invoke=async()=>JSON.parse((await run(python,['-c',
   'import subprocess,sys; p=subprocess.run([sys.executable,sys.argv[1]],input=sys.argv[2].encode("utf8"),capture_output=True,check=True);sys.stdout.buffer.write(p.stdout)',runner,payload],{env,timeout:12000,windowsHide:true})).stdout)
 assert.equal((await invoke()).status,quotaRace?'unavailable':'unconfirmed')
 const snapshot=JSON.parse((await run(python,[reader,dir,U],{timeout:5000,windowsHide:true})).stdout)
 assert.equal(snapshot.rows[0].reviewState,'approved');assert.equal(snapshot.rows[0].delivered,false)
 assert.deepEqual(x.receipt,[quotaRace?'not-sent':'uncertain']);assert.equal(x.called(),0)
 assert.equal((await invoke()).ok,false)
 const {readFileSync,existsSync}=await import('node:fs')
 if(quotaRace)assert.equal(existsSync(join(dir,'simulated-send.log')),false)
 else assert.equal(readFileSync(join(dir,'simulated-send.log'),'utf8').trim(),'approved')
 assert.deepEqual(x.receipt,[quotaRace?'not-sent':'uncertain']);assert.equal(x.called(),0)
})

test('exact native image, folder and unfollow grants are one-shot and independently verified',async t=>{
 let current=true,checks=[],receipts=[]
 const bridge=createLifeVideoActionBridge({getAccountUid:()=>U,getAccountTag:()=>S,enabled:()=>true,
   choose:()=>{throw Error('second model vote forbidden')},verify:()=>({ok:true}),receipt:(_,r)=>receipts.push(r.status),verifyPlatformState:async args=>{checks.push(args);return true}})
 await bridge.start();t.after(()=>bridge.stop())
 async function post(route,body){const env=bridge.env(),r=await fetch(env.BILI_LIFE_ACTION_URL+route,{method:'POST',headers:{authorization:'Bearer '+env.BILI_LIFE_ACTION_TOKEN,'content-type':'application/json'},body:JSON.stringify({...body,uid:U})});return r.json()}
 const variants=[{kind:'video_comment',target:BV,tool:'bili_reply',commentText:'公开评论原文',detail:{type:'meme',name:'分类/笑',sha256:'a'.repeat(64)}},{kind:'video_folder_delete',target:'7654',tool:'bili_favorite_folder_delete',commentText:'',detail:{type:'folder',title:'大肥鱼·主题',createdDay:'2026-12-01'}},{kind:'video_unfollow',target:'8765',tool:'bili_unfollow_creator',commentText:'',detail:{type:'unfollow',followedAt:'2026-11-01T10:00:00'}}]
 for(const v of variants){
   const proof={id:'sealed-test',scope:S,kind:v.kind,expiresAt:Date.now()+60_000},intent=bridge.registerTrustedIntent({proof,kind:v.kind,target:v.target,commentText:v.commentText,detail:v.detail,uid:U,scope:S,isCurrent:()=>current})
   assert.equal(intent.ok,true)
   const body={tool:v.tool,target:v.target,commentText:v.commentText,topLevel:true,detail:v.detail,intentTicket:intent.ticket}
   assert.equal((await post('/life-action',{...body,intentTicket:undefined})).ok,false)
   assert.equal((await post('/life-action',{...body,detail:{...v.detail,extra:true}})).ok,false)
   const grant=await post('/life-action',body);assert.equal(grant.ok,true)
   assert.equal((await post('/life-action',body)).ok,false)
   assert.equal((await post('/life-action-check',{grant:grant.grant})).ok,true)
   current=false;assert.equal((await post('/life-action-check',{grant:grant.grant})).ok,false);current=true
   const result=await post('/life-action-result',{grant:grant.grant,ok:true,receiptId:'123456'})
   assert.equal(result.status,v.kind==='video_comment'?'accepted-unverified':'verified')
 }
 assert.equal(checks.length,2);assert.equal(receipts.length,3)
 const v=variants[0],proof={id:'sealed-image',scope:S,kind:v.kind,expiresAt:Date.now()+60_000},intent=bridge.registerTrustedIntent({proof,kind:v.kind,target:v.target,commentText:v.commentText,detail:v.detail,uid:U,scope:S,isCurrent:()=>true})
 const grant=await post('/life-action',{tool:v.tool,target:BV,commentText:v.commentText,topLevel:true,detail:v.detail,intentTicket:intent.ticket})
 const imageUrl='https://i0.hdslb.com/bfs/new_dyn/abc.png'
 assert.equal((await post('/life-action-result',{grant:grant.grant,ok:true,receiptId:'123456',imageUrl})).status,'verified')
 assert.equal(checks.at(-1).imageUrl,imageUrl)
})
