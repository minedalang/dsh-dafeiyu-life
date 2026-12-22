import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,writeFileSync,readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {classifyCommentVisibility,commentVisibilityCoordinates,commentVisibilitySnapshot,verifyRecent} from '../lib/verify.mjs'
import {readToolAction} from '../lib/read-action-execution-gate.mjs'
import {recentComments} from '../lib/recent-comments.mjs'
import {buildLifeTimeline} from '../lib/life-timeline.mjs'
const R={bvid:'BV1payKzDEd6',rpid:'327806590704',root:'323365764353',kind:'reply',hasReceipt:true}
const c=commentVisibilityCoordinates(R),identity={accountTag:'a'.repeat(16),uid:'123456789',generation:1}
const wire={view:'anonymous-public',bvid:c.bvid,root:c.root,target_rpid:c.rpid,pages_read:1,coverage:'partial',found:true,observed:{rpid:c.rpid,mid:identity.uid,invisible:false}}
const at=Date.parse('2026-12-22T12:00:00Z')
test('public observer requires exact coords, ID, author, and absence of explicit invisibility',()=>{
 assert.equal(classifyCommentVisibility(c,wire,identity.uid,at).status,'public-observed')
 assert.equal(classifyCommentVisibility(c,{...wire,view:'authenticated'},identity.uid,at).status,'unavailable')
 assert.equal(classifyCommentVisibility(c,{...wire,root:'1234567'},identity.uid,at).status,'unavailable')
 assert.equal(classifyCommentVisibility(c,{...wire,observed:{...wire.observed,mid:'999999999'}},identity.uid,at).status,'identity-mismatch')
 assert.equal(classifyCommentVisibility(c,{...wire,observed:{...wire.observed,invisible:true}},identity.uid,at).status,'not-public')
 assert.equal(classifyCommentVisibility(c,{...wire,found:false,observed:null},identity.uid,at).status,'not-found')
 assert.equal(classifyCommentVisibility(c,{error:'risk control'},identity.uid,at).status,'unavailable')
 assert.equal(commentVisibilityCoordinates({...R,root:''}),null)
 assert.equal(commentVisibilityCoordinates({...R,rpid:'12345678901234567890'}),null)
})
test('same physical receipt persists observation separately; failed or negative read never rewrites send ledger; scope change aborts update',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'public-comment-check-'));t.after(()=>rmSync(dir,{recursive:true,force:true}))
 const seen='## 评论记录（发送工具自动写入；成功回执不代表公开可见）\n| '+R.bvid+' | '+R.rpid+' | '+R.root+' | 2026-12-22 19:57:46 | 本地回执文字 |\n'
 writeFileSync(join(dir,'seen.md'),seen)
 let current=true,calls=0
 const options={identity,rows:[R],isCurrent:()=>current,readPublic:async()=>{calls++;return {...wire,found:false,observed:null}},now:()=>at}
 const a=await verifyRecent(dir,options)
 assert.equal(a.checked[0].status,'not-found')
 assert.equal(readFileSync(join(dir,'seen.md'),'utf8'),seen)
 assert.equal(commentVisibilitySnapshot(dir,identity)(R).status,'not-found')
 assert.equal(commentVisibilitySnapshot(dir,{...identity,generation:2})(R),null)
 assert.equal((await verifyRecent(dir,options)).checked.length,0);assert.equal(calls,1)
 await verifyRecent(dir,{...options,force:true,readPublic:async()=>{current=false;return wire}})
 assert.equal(commentVisibilitySnapshot(dir,identity)(R).status,'not-found')
 current=true
 await verifyRecent(dir,{...options,force:true,readPublic:async()=>wire})
 const rows=recentComments(dir,{visibilityFor:commentVisibilitySnapshot(dir,identity)}).rows
 assert.equal(rows[0].commentVisibility.status,'public-observed')
 const diary=buildLifeTimeline({comments:rows,now:Date.parse('2026-12-22T22:00:00Z')})
 assert.match(JSON.stringify(diary),/public-observed/)
 assert.equal(readFileSync(join(dir,'seen.md'),'utf8'),seen)
})
test('anonymous verification has distinct reservation identity but uses same existing thread operation',()=>{
 const args={bvid:R.bvid,root:Number(R.root),target_rpid:Number(R.rpid),num:20}
 const regular=readToolAction('bili_comment_thread',args),anon=readToolAction('bili_comment_thread',{...args,public_view:true})
 assert.equal(regular.operation,anon.operation)
 assert.notEqual(regular.target,anon.target)
 assert.equal(JSON.parse(anon.target).at(-1),'anonymous-public')
 assert.equal(readToolAction('bili_comment_thread',{...args,public_view:false}).target,regular.target)
 assert.throws(()=>readToolAction('bili_comment_thread',{...args,target_rpid:0,public_view:true}))
})

test('automatic public verification is opt-in, single flight and rejects old scope without reading',async()=>{
 const {readFileSync}=await import('node:fs'),vm=await import('node:vm')
 const source=readFileSync(new URL('../index.js',import.meta.url),'utf8')
 const start=source.indexOf('  const automaticCommentVisibilityQueue='),end=source.indexOf('\n  /**',start)
 assert.ok(start>0&&end>start)
 let enabled=false,gen=1;const queued=[],attempts=[]
 const cfg={masterEnabled:true,get commentPublicVisibilityAutoEnabled(){return enabled}}
 const mode={mode:'autonomous-life',revision:1}
 const ctx={cfg,refreshCfg(){},commentVisibilityIdentity:()=>({...identity,generation:gen}),verifying:false,
  automaticSession:{current:()=>true,isCurrent:m=>m===mode,capture:()=>mode},
  instanceWork:{isClosed:()=>false,run:fn=>Promise.resolve().then(fn)},
  setImmediate:fn=>queued.push(fn),validCommentId:x=>/^\d+$/.test(x),runVerify:async (why,row)=>{attempts.push({why,row})}}
 const enqueue=vm.runInNewContext(source.slice(start,end)+'\nqueueAutomaticCommentVisibility',ctx)
 const proof={accountTag:identity.accountTag,bvid:R.bvid,commentReceiptId:R.rpid}
 enqueue(proof);assert.equal(queued.length,0)
 enabled=true;enqueue(proof);enqueue(proof);assert.equal(queued.length,1)
 queued.shift()();await new Promise(resolve=>setImmediate(resolve));assert.equal(attempts.length,1)
 assert.equal(attempts[0].row.rpid,R.rpid)
 enqueue({...proof,commentReceiptId:'327812345408'});gen=2;queued.shift()();await new Promise(resolve=>setImmediate(resolve))
 assert.equal(attempts.length,1)
})

test('life diary retains the original single video link and a separate visibility check, not fallback navigation',()=>{
 const ui=readFileSync(new URL('../lib/management-console.js',import.meta.url),'utf8')
 assert.match(ui,/if\(row\.bvid\)\{const a=node\('a',row\.bvid\+' · 打开视频 ↗'\);a\.href=row\.url\|\|'https:\/\/www\.bilibili\.com\/video\/'\+row\.bvid/)
 assert.match(ui,/commentVisibilityText\(row\.commentVisibility\)/)
 assert.doesNotMatch(ui,/定位根评 ↗|定位评论 ↗|若网页未跳转，可定位根评|若 B站 未定位楼中楼/)
})
