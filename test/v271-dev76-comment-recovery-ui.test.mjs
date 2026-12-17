import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {execFileSync} from 'node:child_process'
import {request} from 'node:http'
import {createLifeOpportunities} from '../lib/life-opportunities.mjs'
import {createLifeVideoActionBridge} from '../lib/life-video-action-bridge.mjs'
import {createAutonomousPlanner} from '../lib/autonomous-planner.mjs'
import {discussionAccountTag} from '../lib/video-discussion-diagnostics.mjs'
import {recoverableCommentCandidates,explainCommentSelection,readOwnedVideoLedgerAsync,readOwnedVideoLedgerForComment,settleRecoveredCommentReview} from '../lib/video-owned-ledger.mjs'
const now=Date.now(),BV='BV1abcde1234',ROUND='a'.repeat(24)
const item=(extra={})=>({bvid:BV,picked:true,roundId:'b'.repeat(24),selectedAt:now-40_000,reviewState:'pending',delivered:false,commented:false,...extra})
test('仅账号原账本近24小时未结算记录可恢复；旧版状态未知不复活',()=>{
 const candidates=[item(),item({bvid:'BV1zzzzy1234',reviewState:'approved'}),item({bvid:'BV1xxxxx1234',reviewState:'passed'}),item({bvid:'BV1mmmm1234',selectedAt:now-86_400_100}),item({bvid:'BV1yyyy1234',commented:true})]
 assert.deepEqual(recoverableCommentCandidates({ok:true,rows:candidates},{now}).map(x=>x.bvid),[BV])
 assert.deepEqual(recoverableCommentCandidates({ok:false,rows:candidates},{now}),[])
 assert.deepEqual(recoverableCommentCandidates({ok:true,rows:[item({reviewState:''})]},{now}),[])
})
test('跨轮只能重新申请 Life 意愿；当前轮原入选、未知发送和错误轮次均保持门禁',()=>{
 assert.deepEqual(explainCommentSelection({ok:true,rows:[item()]},BV,ROUND,{previouslyPicked:true}),{ok:true,recovered:true})
 assert.equal(explainCommentSelection({ok:true,rows:[item({reviewState:'approved'})]},BV,ROUND,{previouslyPicked:true}).ok,false)
 assert.equal(explainCommentSelection({ok:true,rows:[item({delivered:true})]},BV,ROUND,{previouslyPicked:true}).ok,false)
 assert.equal(explainCommentSelection({ok:false,rows:[item()]},BV,ROUND,{previouslyPicked:true}).ok,false)
 assert.equal(explainCommentSelection({ok:true,rows:[item()]},BV,'BAD',{previouslyPicked:true}).ok,false)
})
test('UI 是同源聚合而非旧三区硬搬；行动树由真实决策与回执驱动',()=>{
 const html=readFileSync(new URL('../lib/management-console.html',import.meta.url),'utf8')
 const js=readFileSync(new URL('../lib/management-console.js',import.meta.url),'utf8')
 assert.match(html,/id="life-plan-hub-grid"/)
 assert.match(html,/data-life-plan-filter="materials"/)
 assert.match(html,/id="life-plan-admin"/)
 assert.match(js,/lastOwnerTodos\?\.allItems/)
 assert.match(js,/lifePlansSource\?\.opportunities/)
 assert.match(js,/lifePlansSource\?\.intentions/)
 assert.match(js,/request\('\/life-agent\/decision-traces',undefined, \{pageScope\}\)/)
 assert.doesNotMatch(js,/innerHTML\s*=\s*[^'"\n]*lifePlan/)
})

// Real SQLite -> original read adapter -> existing Life opportunity journal
// -> ordinary model choice -> read-only metadata receipt. No sending fixture.
const UID='1234567',OTHER_UID='7654321',credential={dedeuserid:UID,sessdata:'fixture'},scope=discussionAccountTag(credential)
const second='BV1abcde1235',third='BV1abcde1236',fourth='BV1abcde1237'
const python=process.env.DSH_TEST_PYTHON||'python'
const recoveryHome=async fn=>{
 const dir=mkdtempSync(join(tmpdir(),'dsh-native-recovery-'))
 try{
  const py=`import sqlite3,sys
c=sqlite3.connect(sys.argv[1]);t=int(sys.argv[2])
c.executescript("CREATE TABLE selected_videos(account TEXT,bvid TEXT,day TEXT,round_id TEXT,status TEXT,recorded_at_ms INTEGER);CREATE TABLE seen_observations(account TEXT,bvid TEXT,day TEXT,title TEXT,up TEXT,status TEXT,recorded_at_ms INTEGER);CREATE TABLE comment_receipts(account TEXT,bvid TEXT,rpid TEXT,day TEXT);CREATE TABLE video_comment_reviews(account TEXT,bvid TEXT,state TEXT,updated_at_ms INTEGER)")
for account,bv,state,at in [('${UID}','${BV}','pending',t-1000),('${UID}','${second}','approved',t-500),('${UID}','${third}','pending',t-86400001),('${UID}','${fourth}','pending',t-100),('${OTHER_UID}','${second}','pending',t-100)]:
 c.execute('INSERT INTO selected_videos VALUES(?,?,?,?,?,?)',(account,bv,'2026-11-11','${ROUND}','挑中',at));c.execute('INSERT INTO video_comment_reviews VALUES(?,?,?,?)',(account,bv,state,at))
c.execute('INSERT INTO comment_receipts VALUES(?,?,?,?)',('${UID}','${fourth}','123456','2026-11-11'));c.commit();c.close()`
  execFileSync(python,['-c',py,join(dir,'video-actions.sqlite3'),String(now)])
  const snapshot=async(uid=UID,tag=scope)=>({...await readOwnedVideoLedgerAsync({home:dir,uid,python}),accountTag:tag})
  const setState=state=>execFileSync(python,['-c',"import sqlite3,sys;c=sqlite3.connect(sys.argv[1]);c.execute('UPDATE video_comment_reviews SET state=? WHERE account=? AND bvid=?',sys.argv[2:]);c.commit()",join(dir,'video-actions.sqlite3'),state,UID,BV])
  return await fn(dir,snapshot,setState)
 }finally{rmSync(dir,{recursive:true,force:true})}
}
const makeStore=dir=>createLifeOpportunities({stateDir:dir,getCredential:()=>credential,getAccountTag:()=>scope,now:()=>now})
const makeRecoveryPlanner=(dir,store,snapshot,{choose,read,mode='active',native=true,getGeneration=()=>0,settleDismissal=null}={})=>{
 let models=0,reads=0,continuations=0,lookups=0
 const agent=createAutonomousPlanner({dataDir:dir,now:()=>now,getLifeAccountTag:()=>scope,getLifeAccountGeneration:getGeneration,
  getConfig:()=>({masterEnabled:true,lifeAgentMode:mode,autonomousPlannerEnabled:true,autonomousPlannerDailyLimit:5,
   autonomousPlannerMinutes:5,autonomousPlannerStartHour:0,autonomousPlannerEndHour:24}),hasNativeVideoExploration:()=>native,
  getTodos:()=>[],getLifeOpportunities:opts=>store.list(opts),readLifeCommentRecovery:async()=>{lookups++;return snapshot()},
  settleLifeCommentRecoveryDismissal:settleDismissal||(({scope:tag,generation,bvid,selectedAt,isCurrent})=>tag===scope&&generation===getGeneration()&&isCurrent()?settleRecoveredCommentReview({home:dir,uid:UID,bvid,selectedAt,decision:'pass',python}):{ok:false}),
  recordOpportunityDecision:(...a)=>store.decide(...a),beginInspectedOpportunity:()=>{continuations++;throw Error('recovery must use the atomic inspection-to-episode transaction')},
  executeOpportunityRead:async bvid=>{reads++;return read?read(bvid):{ok:true,bvid,title:'真实公开资料'}},
  invokeModel:async prompt=>{models++;return JSON.stringify(await choose(prompt))},
  executeRead:async()=>({ok:false}),updateTodo:()=>({ok:false}),reflect:async()=>({ok:false})})
 return {agent,get models(){return models},get reads(){return reads},get continuations(){return continuations},get lookups(){return lookups}}
}
test('real legacy pending evidence enters native menu without importing old drafts, terminal rows or send authority',()=>recoveryHome(async(dir,snapshot)=>{
 const store=makeStore(dir),snap=await snapshot(),rows=store.list({recoverySnapshot:snap})
 assert.equal(snap.ok,true);assert.deepEqual(rows.map(x=>x.bvid),[BV]);assert.equal(rows[0].source,'legacy-comment-recovery')
 assert.equal(rows[0].verifiedRead,false);assert.equal(rows[0].eligible,true)
 assert.deepEqual(store.list({recoverySnapshot:{...snap,ok:false}}),[])
 assert.deepEqual(store.list({recoverySnapshot:await snapshot(OTHER_UID,discussionAccountTag({dedeuserid:OTHER_UID,sessdata:'other'}))}),[])
 assert.deepEqual(store.list(),[],'ordinary synchronous diagnostics do not start an extra SQLite read')
 const p=makeRecoveryPlanner(dir,store,snapshot,{choose:prompt=>{
  assert.match(prompt,/legacy-comment-recovery/);assert.match(prompt,/评论考虑尚未完成/)
  return {action:'inspect_opportunity',id:rows[0].id,reason:'想重新了解当时的视频'}
 }})
 const outcome=await p.agent.tick()
 assert.equal(outcome.result,'verified-metadata');assert.equal(p.models,1);assert.equal(p.reads,1);assert.equal(p.continuations,0)
 assert.equal(p.lookups,3);assert.equal(store.recentReads()[0].bvid,BV)
 assert.equal(store.list({recoverySnapshot:await snapshot()}).length,0)
 assert.equal((await snapshot()).rows.find(x=>x.bvid===BV).reviewState,'pending','inspection is not a final old comment decision')
 const [episode]=store.continuations()
 assert.match(episode.id,/^[a-f0-9]{24}$/)
 assert.equal(episode.episodeSteps,1);assert.equal(episode.receipt,'verified-metadata')
 assert.deepEqual(episode.recoveryReview,{bvid:BV,selectedAt:snap.rows.find(x=>x.bvid===BV).selectedAt})
 assert.deepEqual(episode.observedVideoBvids,[],'metadata must not become visual evidence')
 // Reload the actual account-scoped ledger, not an in-memory fixture.
 assert.deepEqual(makeStore(dir).continuations()[0].recoveryReview,episode.recoveryReview)
}))
test('legacy review settled during model choice is not read or reoffered',()=>recoveryHome(async(dir,snapshot,setState)=>{
 const store=makeStore(dir),id=store.list({recoverySnapshot:await snapshot()})[0].id
 const p=makeRecoveryPlanner(dir,store,snapshot,{choose:()=>{setState('approved');return {action:'inspect_opportunity',id,reason:'考虑回访'}}})
 const outcome=await p.agent.tick({force:true,opportunitiesOnly:true})
 assert.equal(p.models,1);assert.equal(p.reads,0);assert.equal(p.continuations,0)
 assert.notEqual(outcome.result,'verified-metadata');assert.deepEqual(store.list({recoverySnapshot:await snapshot()}),[])
}))
test('account generation change while reading the local legacy snapshot discards the entire offered turn',()=>recoveryHome(async(dir,snapshot)=>{
 const store=makeStore(dir);let generation=1
 const p=makeRecoveryPlanner(dir,store,async()=>{const snap=await snapshot();generation++;return snap},{getGeneration:()=>generation,choose:()=>{throw Error('must not call model')}})
 const outcome=await p.agent.tick({force:true,opportunitiesOnly:true})
 assert.equal(outcome.skipped,'life-decision-scope-changed');assert.equal(p.models,0);assert.equal(p.reads,0)
}))
test('native legacy candidate lane is not called in shadow or compatibility mode',()=>recoveryHome(async(dir,snapshot)=>{
 for(const cfg of [{mode:'shadow'},{native:false}]){
  const store=makeStore(dir),p=makeRecoveryPlanner(dir,store,snapshot,{...cfg,choose:()=>{throw Error('must not call model')}})
  await p.agent.tick({force:true,opportunitiesOnly:true});assert.equal(p.lookups,0);assert.equal(p.models,0);assert.equal(p.reads,0)
 }
}))

test('a legacy state settled during metadata I/O cannot record a stale recovery opportunity',()=>recoveryHome(async(dir,snapshot,setState)=>{
 const store=makeStore(dir),id=store.list({recoverySnapshot:await snapshot()})[0].id
 const p=makeRecoveryPlanner(dir,store,snapshot,{choose:()=>({action:'inspect_opportunity',id,reason:'愿意重新核实资料'}),
  read:bvid=>{setState('passed');return {ok:true,bvid,title:'真实但已不属于当前恢复候选的资料'}}})
 const outcome=await p.agent.tick({force:true,opportunitiesOnly:true})
 assert.equal(p.reads,1);assert.equal(p.lookups,3);assert.equal(p.continuations,0)
 assert.notEqual(outcome.result,'verified-metadata');assert.deepEqual(store.recentReads(),[])
 assert.equal((await snapshot()).rows.find(x=>x.bvid===BV).reviewState,'passed')
}))

// Real host callback + original loopback bridge + subprocess SQLite writer.
// Only the model decision and the active host bindings are fixture inputs.
const hostReviewCallback=(dir,{generation=()=>0,settle=settleRecoveredCommentReview}={})=>{
 const source=readFileSync(new URL('../index.js',import.meta.url),'utf8')
 const start=source.indexOf('    onCommentReview:async (')
 const end=source.indexOf('    onCommentDiagnostic:',start)
 assert.ok(start>=0&&end>start)
 const expression=source.slice(start,end).trim().replace(/^onCommentReview:/,'').replace(/,$/,'')
 const row={roundId:ROUND,scope,previouslyPickedBvids:new Set([BV]),reviewBvids:new Set(),reviewed:0,wanted:0,passed:0,insufficient:0}
 const ctx={currentVideoCommentDiagnostics:row,refreshCfg:()=>{},cfg:{masterEnabled:true,autoComment:true,commentDailyLimit:3,commentPerRound:2,pythonPath:python},
  trustedLifeAccountTag:()=>scope,accountBinding:{status:()=>({activeUid:UID}),generation},stateDir:dir,
  readOwnedVideoLedgerForComment,explainCommentSelection,settleRecoveredCommentReview:settle}
 return {row,callback:Function(...Object.keys(ctx),'return ('+expression+')')(...Object.values(ctx))}
}
const reviewPayload={uid:UID,roundId:ROUND,bvid:BV,decision:'consider',draft:'',evidence:'本轮已重新读取真实视频材料，提供公开内容作为评论考虑依据。'}
const bridgeRequest=async(bridge,route,payload)=>{
 const env=bridge.env(),body=JSON.stringify(payload)
 return new Promise((resolve,reject)=>{
  const req=request(env.BILI_LIFE_ACTION_URL+route,{method:'POST',agent:false,headers:{authorization:'Bearer '+env.BILI_LIFE_ACTION_TOKEN,'content-type':'application/json','content-length':Buffer.byteLength(body),connection:'close'}},res=>{
   let raw='';res.setEncoding('utf8');res.on('data',chunk=>{raw+=chunk});res.on('error',reject)
   res.on('end',()=>{try{resolve({status:res.statusCode,body:JSON.parse(raw)})}catch(e){reject(e)}})
  });req.on('error',reject);req.setTimeout(15000,()=>req.destroy(Error('fixture HTTP timeout')));req.end(body)
 })
}
test('recovered final Life decision is durably settled by actual host callback before bridge returns; no Python caller acknowledgement needed',()=>recoveryHome(async(dir,snapshot)=>{
 const {callback,row}=hostReviewCallback(dir)
 let models=0
 const bridge=createLifeVideoActionBridge({getAccountUid:()=>UID,getAccountTag:()=>scope,
  onCommentReview:callback,choose:async()=>{models++;return {ok:false,action:'skip'}},verify:()=>({ok:false}),receipt:()=>{}})
 await bridge.start()
 try{
  const result=await bridgeRequest(bridge,'/life-comment-review',reviewPayload)
  assert.equal(result.status,200);assert.equal(result.body.decision,'pass')
  const history=(await snapshot()).rows.find(x=>x.bvid===BV)
  assert.equal(history.reviewState,'passed');assert.equal(history.delivered,false);assert.equal(row.passed,1)
  // Fresh host diagnostic context after restart still cannot reoffer the old decision.
  const restarted=hostReviewCallback(dir)
  assert.equal((await restarted.callback({roundId:ROUND,bvid:BV,decision:'want',checkOnly:true})).ok,false)
  assert.equal(models,1)
 }finally{await bridge.closeAndWait()}
}))
test('concurrent recovery settlement has one winner, preserves other accounts, receipts and original timestamp window',()=>recoveryHome(async(dir,snapshot)=>{
 const rows=(await snapshot()).rows
 const settle=(bvid,decision,selectedAt=rows.find(x=>x.bvid===bvid).selectedAt)=>settleRecoveredCommentReview({home:dir,uid:UID,bvid,selectedAt,decision,python})
 assert.equal((await settle(BV,'want',rows.find(x=>x.bvid===BV).selectedAt-1)).ok,false)
 for(const bv of [second,third,fourth])assert.equal((await settle(bv,'want')).ok,false)
 const races=await Promise.all([settle(BV,'want'),settle(BV,'pass')])
 assert.equal(races.filter(x=>x.ok).length,1)
 const actual=(await snapshot()).rows.find(x=>x.bvid===BV)
 assert.equal(actual.reviewState,races[0].ok?'approved':'passed');assert.equal(actual.delivered,false)
 assert.equal((await snapshot(OTHER_UID)).rows.find(x=>x.bvid===second).reviewState,'pending')
 assert.equal((await settle(BV,'want')).ok,false)
}))
test('terminal decision committed between final read and settlement prevents recovered approval from being returned',()=>recoveryHome(async(dir,snapshot,setState)=>{
 // Interleave the other writer after the final eligibility read, not merely before it.
 const race=hostReviewCallback(dir,{settle:async args=>{setState('passed');return settleRecoveredCommentReview(args)}})
 const racing=createLifeVideoActionBridge({getAccountUid:()=>UID,getAccountTag:()=>scope,onCommentReview:race.callback,
  choose:async()=>({ok:true,proof:{id:'fixture',expiresAt:Date.now()+60_000},publicCommentText:'本轮自主短评'}),verify:()=>({ok:true}),receipt:()=>{}})
 await racing.start()
 try{
  assert.equal((await bridgeRequest(racing,'/life-comment-review',reviewPayload)).status,409)
  assert.equal(race.row.wanted,0)
  assert.equal((await snapshot()).rows.find(x=>x.bvid===BV).reviewState,'passed')
  assert.equal((await bridgeRequest(racing,'/life-action',{uid:UID,roundId:ROUND,tool:'bili_reply',target:BV,topLevel:true,commentText:'本轮自主短评'})).status,409)
 }finally{await racing.closeAndWait()}
}))
test('legacy approval cannot cross a same-account generation change before dispatch',()=>recoveryHome(async(dir,snapshot)=>{
 let generation=1
 const {callback}=hostReviewCallback(dir,{generation:()=>generation})
 const bridge=createLifeVideoActionBridge({getAccountUid:()=>UID,getAccountTag:()=>scope,getAccountGeneration:()=>generation,onCommentReview:callback,
  choose:async()=>({ok:true,proof:{id:'fixture',expiresAt:Date.now()+60_000},publicCommentText:'本轮自主短评'}),verify:()=>({ok:true}),receipt:()=>{}})
 await bridge.start()
 try{
  const approved=await bridgeRequest(bridge,'/life-comment-review',reviewPayload)
  assert.equal(approved.body.canPost,true);assert.equal((await snapshot()).rows.find(x=>x.bvid===BV).reviewState,'approved')
  generation++
  assert.equal((await bridgeRequest(bridge,'/life-action',{uid:UID,roundId:ROUND,tool:'bili_reply',target:BV,topLevel:true,commentText:approved.body.publicCommentText})).status,409)
 }finally{await bridge.closeAndWait()}
}))
test('unknown local settlement result is not retried or converted to success',async()=>{
 let attempts=0
 const r=await settleRecoveredCommentReview({home:'/fixture',uid:UID,bvid:BV,selectedAt:now,decision:'want',runner:async()=>{attempts++;throw Object.assign(Error('timeout'),{killed:true})}})
 assert.equal(r.ok,false);assert.equal(attempts,1);assert.equal(r.code,'selection-reader-timeout')
})

// Real host callback extracted verbatim, original bridge and SQLite settlement.
const nativeClaimCallback=(dir,store,{generation=()=>0,settle=settleRecoveredCommentReview}={})=>{
 const source=readFileSync(new URL('../index.js',import.meta.url),'utf8')
 const start=source.indexOf('    claimRecoveredReview:async('),end=source.indexOf('    onVerifiedAction:',start)
 assert.ok(start>=0&&end>start)
 const expression=source.slice(start,end).trim().replace(/^claimRecoveredReview:/,'').replace(/,$/,'')
 const ctx={trustedLifeAccountTag:()=>scope,accountBinding:{generation,status:()=>({activeUid:UID})},lifeOpportunities:store,
  stateDir:dir,cfg:{pythonPath:python},settleRecoveredCommentReview:settle}
 return Function(...Object.keys(ctx),'return ('+expression+')')(...Object.values(ctx))
}
const recoverEpisode=async(dir,snapshot)=>{
 const store=makeStore(dir),snap=await snapshot(),cue=store.list({recoverySnapshot:snap})[0]
 const proof={ok:true,bvid:BV,title:'真实公开资料'}
 assert.equal(store.decide(cue.id,'inspect',{result:'verified-metadata',title:proof.title,recoverySnapshot:snap}).ok,false)
 assert.equal(store.list({recoverySnapshot:snap})[0].eligible,true,'failed inspection must not close opportunity')
 const saved=store.decide(cue.id,'inspect',{result:'verified-metadata',title:proof.title,recoverySnapshot:snap,recoveryProof:proof})
 assert.equal(saved.ok,true)
 return {store,episode:store.continuations().find(x=>x.id===saved.episodeId)}
}
const nativeTicket=(bridge,episode,extra={})=>bridge.registerTrustedIntent({proof:{id:'native-'+Math.random(),expiresAt:Date.now()+60_000},
 kind:'video_comment',target:BV,commentText:'本轮自主短评',uid:UID,scope,episodeId:episode.id,recoveryReview:episode.recoveryReview,...extra})
const sendNative=(bridge,ticket)=>bridgeRequest(bridge,'/life-action',{uid:UID,tool:'bili_reply',target:BV,topLevel:true,commentText:'本轮自主短评',intentTicket:ticket})
test('native recovery uses exact source receipt and grants only one concurrent claimant; no platform success fabricated',()=>recoveryHome(async(dir,snapshot)=>{
 const {store,episode}=await recoverEpisode(dir,snapshot)
 const bridge=createLifeVideoActionBridge({getAccountUid:()=>UID,getAccountTag:()=>scope,claimRecoveredReview:nativeClaimCallback(dir,store),
  choose:async()=>{throw Error('no second willingness vote')},verify:()=>({ok:true}),receipt:()=>{}})
 await bridge.start()
 try{
  const a=nativeTicket(bridge,episode),b=nativeTicket(bridge,episode)
  assert.equal(a.ok,true);assert.equal(b.ok,true)
  const result=await Promise.all([sendNative(bridge,a.ticket),sendNative(bridge,b.ticket)])
  assert.deepEqual(result.map(r=>r.status).sort(),[200,409])
  assert.equal((await sendNative(bridge,a.ticket)).status,409)
  assert.equal((await sendNative(bridge,b.ticket)).status,409)
  const row=(await snapshot()).rows.find(x=>x.bvid===BV)
  assert.equal(row.reviewState,'approved');assert.equal(row.delivered,false)
 }finally{await bridge.closeAndWait()}
}))
test('native recovery cannot claim a source that was settled after metadata inspection',()=>recoveryHome(async(dir,snapshot,setState)=>{
 const {store,episode}=await recoverEpisode(dir,snapshot)
 setState('passed')
 const bridge=createLifeVideoActionBridge({getAccountUid:()=>UID,getAccountTag:()=>scope,claimRecoveredReview:nativeClaimCallback(dir,store),
  choose:async()=>{throw Error('no second vote')},verify:()=>({ok:true}),receipt:()=>{}})
 await bridge.start()
 try{
  const a=nativeTicket(bridge,episode)
  assert.equal((await sendNative(bridge,a.ticket)).status,409)
  assert.equal((await snapshot()).rows.find(x=>x.bvid===BV).reviewState,'passed')
 }finally{await bridge.closeAndWait()}
}))
test('native recovery account generation change during local settlement cannot return a grant',()=>recoveryHome(async(dir,snapshot)=>{
 const {store,episode}=await recoverEpisode(dir,snapshot)
 let generation=1
 const claim=nativeClaimCallback(dir,store,{generation:()=>generation,settle:async args=>{
  const r=await settleRecoveredCommentReview(args);generation++;return r
 }})
 const bridge=createLifeVideoActionBridge({getAccountUid:()=>UID,getAccountTag:()=>scope,getAccountGeneration:()=>generation,claimRecoveredReview:claim,
  choose:async()=>{throw Error('no second vote')},verify:()=>({ok:true}),receipt:()=>{}})
 await bridge.start()
 try{
  const a=nativeTicket(bridge,episode)
  assert.equal((await sendNative(bridge,a.ticket)).status,409)
  assert.equal((await snapshot()).rows.find(x=>x.bvid===BV).reviewState,'approved')
  assert.equal((await sendNative(bridge,a.ticket)).status,409)
 }finally{await bridge.closeAndWait()}
}))


test('explicit native dismissal settles only the same old pending review; defer does not settle',()=>recoveryHome(async(dir,snapshot)=>{
 const store=makeStore(dir),id=store.list({recoverySnapshot:await snapshot()})[0].id
 const p=makeRecoveryPlanner(dir,store,snapshot,{choose:()=>({action:'dismiss',id,reason:'不再考虑这次旧评论机会'})})
 const result=await p.agent.tick({force:true,opportunitiesOnly:true});assert.equal(result.result,'opportunity-recorded');assert.equal(p.reads,0)
 const snap=await snapshot();assert.equal(snap.rows.find(x=>x.bvid===BV).reviewState,'passed');assert.equal(snap.rows.find(x=>x.bvid===second).reviewState,'approved')
 assert.equal((await snapshot(OTHER_UID)).rows.find(x=>x.bvid===second).reviewState,'pending')
 assert.deepEqual(makeStore(dir).list({recoverySnapshot:snap}),[])
}))
test('native defer leaves old review pending; failed dismissal settlement cannot be shown as completed',()=>recoveryHome(async(dir,snapshot)=>{
 const store=makeStore(dir),id=store.list({recoverySnapshot:await snapshot()})[0].id
 let claims=0
 const p=makeRecoveryPlanner(dir,store,snapshot,{choose:()=>({action:'dismiss',id,reason:'不再考虑'}),settleDismissal:async()=>{claims++;return {ok:false}}})
 const result=await p.agent.tick({force:true,opportunitiesOnly:true});assert.notEqual(result.result,'opportunity-recorded');assert.equal(claims,1);assert.equal(store.list({recoverySnapshot:await snapshot()})[0].id,id)
 const p2=makeRecoveryPlanner(dir,store,snapshot,{choose:()=>({action:'defer',id,reason:'以后再考虑'}),settleDismissal:async()=>{claims++;return {ok:false}}})
 const deferred=await p2.agent.tick({force:true,opportunitiesOnly:true});assert.equal(deferred.result,'opportunity-recorded');assert.equal(claims,1);assert.equal((await snapshot()).rows.find(x=>x.bvid===BV).reviewState,'pending')
}))
