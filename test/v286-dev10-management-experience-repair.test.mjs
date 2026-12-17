import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,writeFileSync,rmSync,readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {Readable} from 'node:stream'
import {apply} from './helpers/ready-host.mjs'
import {createAccountBinding} from '../lib/account-binding.mjs'
import {currentLifeAccountScope} from '../lib/account-life-scope.mjs'
import {createLifeMemoryGateway} from '../lib/life-memory-gateway.mjs'
import {prepareGeneralExperience} from '../lib/life-general-experience.mjs'
import {classifyRuntimeLine} from '../lib/runtime-log-view.mjs'

const text='主人制作了名为星河七号的小木船，完成后很有成就感。'
const other='另一账号制作了名为星河七号的模型，不能跨账号读取。'
test('真实 owner 管理路由可查看已落盘通用经历，保留原模型结果及同源、账号与遗忘边界',async t=>{
 const home=mkdtempSync(join(tmpdir(),'dsh-dev10-admin-')),root=join(home,'bili-duty');mkdirSync(root)
 t.after(()=>rmSync(home,{recursive:true,force:true}));let handler,principal='owner';const credential={dedeuserid:'10001',sessdata:'fixture-only',bili_jct:'fixture-only'}
 writeFileSync(join(root,'bili_credential.json'),JSON.stringify(credential))
 const binding=createAccountBinding({dataDir:root}),tag=currentLifeAccountScope({dataDir:root,accountBinding:binding,credential})
 let scope=tag;const clock=Date.now(),gateway=createLifeMemoryGateway({dataDir:root,getAccountTag:()=>scope,getConfig:()=>({mainSessionMemoryEnabled:true}),now:()=>clock})
 try{
  for(const [accountTag,summary,eventId,at] of [[tag,text,'new',clock-1000],['b'.repeat(16),other,'other',clock-1000],[tag,'星河七号早已遗忘的旧经历，不可恢复。','old',clock-1000*86400000]]){
   scope=accountTag;const e=prepareGeneralExperience({memoryKind:'experience',eventId,sourceText:'主人分享了一段真实生活经历',semanticSummary:summary,importance:.65,at,accountTag});assert.ok(e);assert.equal(gateway.recordEvents([e]).added,1)
  }
 }finally{gateway.close()}
 const ctx={get:k=>k==='dshHomePath'?(...xs)=>join(home,...xs):undefined,logger:{info(){},warn(){}},tools:{register(){}},connection:{requestRejection(){},admit(){return {peer:{principal:{kind:principal}}}}},webServer:{register(x){handler=x.handler;return {dispose(){}}}},effect:(f)=>f(),settings:{describe(){return []}}}
 apply(ctx,{masterEnabled:false,mainSessionMemoryEnabled:true,mainSessionMemorySemanticEnabled:false})
 const call=async(method,path,body,origin='http://127.0.0.1:7012')=>{const req=Readable.from(body?[Buffer.from(JSON.stringify(body))]:[]);req.method=method;req.url='/api/bili-duty/'+path;req.headers={host:'127.0.0.1:7012',origin};let code,payload='';await handler(req,{writeHead(c){code=c},end(s){payload+=String(s??'')}});return {code,data:JSON.parse(payload)}}
 const history=await call('GET','main-session/history');assert.equal(history.code,200,JSON.stringify(history.data));assert.equal(history.data.rows.filter(r=>r.kind==='experience').length,1);assert.match(history.data.rows[0].summary,/星河七号/)
 const recalled=await call('POST','main-session/memory/recall',{query:'星河七号'});assert.equal(recalled.code,200,JSON.stringify(recalled.data));assert.equal(recalled.data.ownerExperiences.length,1);assert.match(recalled.data.ownerExperiences[0].summary,/星河七号/)
 assert.doesNotMatch(JSON.stringify(recalled.data.context),/星河七号/);assert.equal(recalled.data.episodes.some(r=>r.kind==='experience'),false)
 assert.doesNotMatch(JSON.stringify(recalled.data),/另一账号|早已遗忘|sourceIdentity/)
 const graph=await call('GET','main-session/memory/neural?q='+encodeURIComponent('星河七号')+'&limit=1000')
 assert.equal(graph.code,200,JSON.stringify(graph.data))
 const node=graph.data.nodes.find(n=>n.summary.includes('星河七号'))
 assert.ok(node);assert.equal(node.matched,true);assert.equal(node.kind,'experience');assert.equal(node.clarity,'clear');assert.equal(node.matchType,'keyword');assert.equal(node.similarity,undefined)
 assert.equal(graph.data.edges.some(e=>e.from===node.id||e.to===node.id),false)
 assert.doesNotMatch(JSON.stringify(graph.data),/另一账号|早已遗忘|sourceIdentity/)
 const filtered=await call('GET','main-session/memory/neural?q='+encodeURIComponent('星河七号')+'&kind=relationship&limit=1000')
 assert.equal(filtered.code,200);assert.equal(filtered.data.nodes.find(n=>n.id===node.id)?.matched,false)
 assert.equal((await call('GET','main-session/memory/neural',null,'https://hostile.invalid')).code,403)
 const miss=await call('POST','main-session/memory/recall',{query:'遥远宇宙'});assert.deepEqual(miss.data.ownerExperiences,[])
 assert.equal((await call('GET','main-session/history',null,'https://hostile.invalid')).code,403)
 principal='guest';assert.equal((await call('POST','main-session/memory/recall',{query:'星河七号'})).code,403);assert.equal((await call('GET','main-session/memory/neural')).code,403)
})

test('历史与新整理日志仅投影已知结构化计数，不推断保存或泄露私密正文',()=>{
 const classify=s=>classifyRuntimeLine('2026-12-04T14:43:22.133+08:00  '+s,{source:'duty.log'})
 const old=classify('主 Session 当前轮次经历整理：受理 1 条（已知重复 0 条）');assert.equal(old.category,'memory');assert.equal(old.level,'info');assert.deepEqual(old.counts,[{label:'受理',value:1},{label:'已知重复',value:0}]);assert.equal(old.message,'主 Session 自动经历整理')
 const current=classify('主 Session 当前轮次经历整理：受理 4 条（已知重复 1 条），确认保存 1 条，等待补偿 1 条，未确认保存 1 条');assert.deepEqual(current.counts.map(c=>c.value),[4,1,1,1,1])
 const empty=classify('主 Session 当前轮次经历整理：无需保存');assert.match(empty.message,/无需保存/);assert.equal(empty.counts,undefined)
 const partial=classify('私密经历整理：主 Session 当前轮次经历未完整受理：experience-not-admitted；受理 1 条（已知重复 0 条），确认保存 0 条，等待补偿 1 条，未确认保存 0 条');assert.equal(partial.level,'warning');assert.equal(partial.category,'memory');assert.deepEqual(partial.counts.map(c=>c.value),[1,0,0,1,0])
 const independent=classify('主 Session 当前轮次经历未完整受理：experience-not-admitted；受理 2 条（已知重复 0 条），确认保存 2 条，等待补偿 0 条，未确认保存 0 条，明确未写入 1 条');assert.equal(independent.level,'warning');assert.deepEqual(independent.counts.map(c=>c.value),[2,0,2,0,0,1]);assert.equal(independent.counts.at(-1).label,'明确未写入')
 const privateLine=classify('主 Session 当前轮次经历整理：受理 1 条（已知重复 0 条）私人聊天正文SECRET');assert.equal(privateLine.counts,undefined);assert.doesNotMatch(JSON.stringify(privateLine),/SECRET|私人聊天正文/)
})
