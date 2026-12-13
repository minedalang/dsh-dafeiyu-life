import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,readFileSync,writeFileSync,existsSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {continuationMenu,parseContinuationDecision} from '../lib/life-continuation.mjs'
import {verifyEpisodeVideoVisual} from '../lib/life-episode-video-visual.mjs'
import {summarizeVideoFunnel,consumeVideoFunnel,videoFunnelReport} from '../lib/video-round-funnel.mjs'
import {classifyVideoCommentRound} from '../lib/video-comment-readiness.mjs'
import {mcpIntegrity,repairReviewedMcp} from '../lib/mcp-reviewed-repair.mjs'
import {ensureHomeFiles} from '../lib/state.mjs'
import {createHash} from 'node:crypto'
import {fileURLToPath} from 'node:url'
import {readdirSync,symlinkSync,lstatSync} from 'node:fs'

const a='BV1abcDEF123',b='BV1defABC456',c='BV1xyzDEF789'

test('real tool outcomes create a bounded, non-sensory video funnel',()=>{
  const events=[
    {tool:'bili_search',ok:true,candidates:[a,b,c,a]},
    {tool:'bili_video_info',bvid:a,ok:true,stat:{view:2000,like:40,reply:4}},
    {tool:'bili_subtitle',bvid:a,ok:true,content:true},
    {tool:'bili_comments',bvid:a,ok:true,content:true},
    {tool:'bili_ledger_mark',bvid:a,ok:true,status:'picked',recorded:true},
    {tool:'bili_video_info',bvid:b,ok:true,stat:{view:50,like:1,reply:0}},
    {tool:'bili_ledger_mark',bvid:b,ok:true,status:'skipped',duplicate:false},
    {tool:'bili_video_info',bvid:c,ok:false}
  ]
  const result=summarizeVideoFunnel(events,{views:1000,likes:10,replies:3})
  assert.equal(result.candidates,3)
  assert.equal(result.metadataVerified,2)
  assert.equal(result.contentRead,1)
  assert.equal(result.selected,1)
  assert.equal(result.heatInsufficient,1)
  assert.equal(result.metadataFailed,1)
  assert.equal(result.notDeepRead,2)
  assert.match(videoFunnelReport(result,{targetRead:8,targetPick:8}),/工具真实回执/)
  assert.ok(!JSON.stringify(result).includes('评论正文'))
})

test('only the named round sidecar is consumed; no sidecar means unknown',()=>{
  const dir=mkdtempSync(join(tmpdir(),'bili-dev66-'))
  try{
    const id='a'.repeat(24),folder=join(dir,'video-round-observations')
    mkdirSync(folder)
    const file=join(folder,id+'.jsonl')
    writeFileSync(file,JSON.stringify({tool:'bili_video_info',bvid:a,ok:true,stat:{view:20,like:0,reply:0}})+'\n')
    const data=consumeVideoFunnel({stateDir:dir,roundId:id,config:{minVideoViews:1000,minVideoLikes:10,minVideoReplies:3}})
    assert.equal(data.metadataVerified,1)
    assert.equal(data.heatInsufficient,1)
    assert.equal(existsSync(file),false)
    assert.equal(consumeVideoFunnel({stateDir:dir,roundId:id}),null)
    assert.equal(consumeVideoFunnel({stateDir:dir,roundId:'../bad'}),null)
  }finally{rmSync(dir,{recursive:true,force:true})}
})

test('one rejected comment review cannot be relabeled as voluntary silence',()=>{
  const diagnosed=classifyVideoCommentRound({gate:'configured',pickedCount:2,exitCode:0,
    review:{reviewed:1,passed:1,reviewRejected:1}})
  assert.equal(diagnosed.code,'comment-review-rejected')
})

test('repair and runtime gate require identical reviewed Python modules',()=>{
  const repair=readFileSync(new URL('../lib/mcp-reviewed-repair.mjs',import.meta.url),'utf8')
  const host=readFileSync(new URL('../index.js',import.meta.url),'utf8')
  for(const name of ['mcp_server.py','read_action_gate.py','shared_read_budget.py','life_metadata_diagnostics.py',
    'vision_fallback_evidence.py','outbound_action_gate.py'])assert.match(repair,new RegExp(name.replace('.','\\.')))
  assert.match(host,/const integrity=mcpIntegrity\(\{stateDir,pluginDir\}\)\s*if\(integrity\.matched\)return true/)
  assert.equal(typeof mcpIntegrity,'function')
})


test('vision receipt is optional at any point in a video round, with per-BV dedup and no fabricated view',()=>{
 const visual=(bv,ok)=>({tool:'bili_preview_vision',bvid:bv,ok,visual:ok})
 const events=[
  {tool:'bili_video_info',bvid:a,ok:true,stat:{view:3000,like:50,reply:12}},
  {tool:'bili_comments',bvid:a,ok:true,content:true},
  {tool:'bili_ledger_mark',bvid:a,ok:true,status:'picked',recorded:true},
  visual(a,true),visual(a,true), // visual choice after selecting and reading discussion
  {tool:'bili_video_info',bvid:b,ok:true,stat:{view:5000,like:55,reply:20}},
  visual(b,false), // failed frames are attempts, not verified observations
  visual(c,true) // a curious, genuinely observed BV need not be selected
 ]
 const result=summarizeVideoFunnel(events,{views:1000,likes:10,replies:3})
 assert.equal(result.selected,1)
 assert.equal(result.visualAttempted,3)
 assert.equal(result.visualVerified,2)
 assert.equal(result.contentRead,1,'visual proof is not confused with subtitle/comment evidence')
 assert.equal(result.toolErrors,1)
 assert.match(videoFunnelReport(result),/视觉观察 3 条 BV，其中 2 条/)
 assert.equal(result.rows.find(x=>x.bvid===b).visualVerified,false)
 assert.ok(result.rows.some(x=>x.bvid===c&&x.visualVerified===true))
 const withoutVision=summarizeVideoFunnel([{tool:'bili_ledger_mark',bvid:a,ok:true,status:'picked',recorded:true}])
 assert.equal(withoutVision.visualVerified,0,'selected does not imply watching')
})

test('after picking, video agent can still elect unified watch; visual evidence still requires real receipts',()=>{
 const host=readFileSync(new URL('../index.js',import.meta.url),'utf8')
 const py=readFileSync(new URL('../vendor/bilibili-mcp/mcp_server.py',import.meta.url),'utf8')
 const at=Date.parse('2026-12-13T12:00:00Z'),id='a'.repeat(24)
 const row={id,status:'inspected',selectedBvid:a,selectedTitle:'真实作品',metadataAt:at-1000,expiresAt:at+60000,nextAt:at,discussionReadBvids:[a],observedVideoBvids:[]}
 const menu=continuationMenu(row,{at})
 assert.ok(menu.some(x=>x.action==='observe_video'&&x.bvid===a))
 assert.equal(parseContinuationDecision(JSON.stringify({action:'observe_video',id,bvid:a,viewDepth:'standard'}),menu).action,'observe_video')
 assert.ok(!continuationMenu({...row,observedVideoBvids:[a]},{at}).some(x=>x.action==='observe_video'))
 assert.match(host,/executeLifeVideoObservation:async/)
 assert.match(host,/lifeChoiceVerified:true/)
 const receipt={ok:true,bvid:a,viewDepth:'standard',info:{duration:10},visual:{ok:true,status:'analyzed'},videoEvidence:{verifiedContent:true,sources:[{kind:'preview_visual_analysis',status:'analyzed',timePointsMs:[1000]}]},perceptionHandoff:{video:{source:'low-resolution-preview',frameCount:1,frameTimesMs:[1000],modelDescription:'真实采样画面'}}}
 assert.equal(verifyEpisodeVideoVisual({result:{ok:true,bvid:a},bvid:a,depth:'standard'}),null)
 assert.equal(verifyEpisodeVideoVisual({result:{...receipt,visual:{ok:false,status:'failed'}},bvid:a,depth:'standard'}),null)
 assert.equal(verifyEpisodeVideoVisual({result:receipt,bvid:a,depth:'standard'}).frameCount,1)
 assert.match(host,/bili_watch_video/)
 // The legacy Python path's original guards still exist and stay tested.
 assert.match(py,/async def bili_watch_video/)
 assert.match(py,/video-not-selected-in-current-round/)
 assert.match(py,/_VIDEO_FUNNEL_TOOLS[\s\S]{0,420}'bili_preview_vision'/)
 assert.match(py,/data\.get\('status'\) in \('analyzed', 'cached'\)/)
 assert.match(py,/len\(str\(data\.get\('description'\) or ''\)\.strip\(\)\) >= 8/)
})


const pluginRoot=fileURLToPath(new URL('../',import.meta.url))
const sha=bytes=>createHash('sha256').update(bytes).digest('hex')
const mcpFixture=fn=>{const stateDir=mkdtempSync(join(tmpdir(),'mcp-reviewed-'));try{ensureHomeFiles(pluginRoot,stateDir);return fn(stateDir)}finally{rmSync(stateDir,{recursive:true,force:true})}}
test('reviewed MCP repair diagnoses all mismatches and backs up old bytes before installing',()=>mcpFixture(stateDir=>{
 const a='mcp_server.py',b='shared_read_budget.py',old='old or customized content\n'
 writeFileSync(join(stateDir,a),old);rmSync(join(stateDir,b))
 const status=mcpIntegrity({stateDir,pluginDir:pluginRoot});assert.equal(status.matched,false)
 assert.deepEqual(status.files.filter(x=>!x.matched).map(x=>[x.name,x.present]),[[a,true],[b,false]])
 assert.throws(()=>repairReviewedMcp({stateDir,pluginDir:pluginRoot,confirm:false}),/明确确认/)
 assert.equal(readFileSync(join(stateDir,a),'utf8'),old)
 const result=repairReviewedMcp({stateDir,pluginDir:pluginRoot,confirm:'BACKUP_AND_INSTALL_BUNDLED_MCP'})
 assert.equal(result.repaired,true);assert.equal(result.backupCreated,true)
 assert.equal(mcpIntegrity({stateDir,pluginDir:pluginRoot}).matched,true)
 const backup=readdirSync(stateDir).find(x=>x.startsWith(a+'.before-repair-'));assert.ok(backup);assert.equal(readFileSync(join(stateDir,backup),'utf8'),old)
 for(const name of [a,b])assert.equal(readFileSync(join(stateDir,'.shipped-'+name+'.sha'),'utf8').trim(),sha(readFileSync(join(stateDir,name))))
}))
test('reviewed MCP repair preflights every file before touching earlier scripts, rejects dangling links',t=>mcpFixture(stateDir=>{
 const first=join(stateDir,'mcp_server.py'),last=join(stateDir,'outbound_action_gate.py'),old='custom code\n'
 writeFileSync(first,old);rmSync(last)
 try{symlinkSync(join(stateDir,'missing-target'),last,'file')}catch(e){if(['EPERM','EACCES','ENOSYS'].includes(e.code)){t.skip('symlink unavailable');return}throw e}
 assert.throws(()=>repairReviewedMcp({stateDir,pluginDir:pluginRoot,confirm:'BACKUP_AND_INSTALL_BUNDLED_MCP'}),/安全/)
 assert.equal(readFileSync(first,'utf8'),old);assert.equal(lstatSync(last).isSymbolicLink(),true)
 assert.equal(readdirSync(stateDir).some(x=>x.includes('.before-repair-')),false)
 assert.throws(()=>mcpIntegrity({stateDir,pluginDir:pluginRoot}),/安全/)
}))

test('dev.144 reviewed repair of matching scripts refreshes all version markers without replacing scripts',()=>mcpFixture(stateDir=>{
 const names=mcpIntegrity({stateDir,pluginDir:pluginRoot}).files.map(x=>x.name)
 const bytes=names.map(n=>readFileSync(join(stateDir,n)))
 for(const name of names)writeFileSync(join(stateDir,'.shipped-'+name+'.sha'),'obsolete\n')
 const result=repairReviewedMcp({stateDir,pluginDir:pluginRoot,confirm:'BACKUP_AND_INSTALL_BUNDLED_MCP'})
 assert.equal(result.repaired,false);assert.equal(result.backupCreated,false)
 for(const [i,name] of names.entries()){
   assert.deepEqual(readFileSync(join(stateDir,name)),bytes[i]);assert.equal(readFileSync(join(stateDir,'.shipped-'+name+'.sha'),'utf8').trim(),sha(bytes[i]))
 }
}))
