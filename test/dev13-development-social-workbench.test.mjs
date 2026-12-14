import test from 'node:test'
import assert from 'node:assert/strict'
import {createDevelopmentSocialWorkbench} from '../lib/development-social-workbench.mjs'
const response=(action='reply',text='真实模型夹具生成内容')=>JSON.stringify({items:[{id:'0',action,messages:action==='reply'?[text]:[],reply:action==='reply'?text:'SKIP',mood:'neutral',intensity:0}]})
test('management workbench uses the original model batcher and synthetic transport, without external sends',{timeout:15000},async()=>{
 let calls=0;const prompts=[]
 const w=createDevelopmentSocialWorkbench({getScope:()=> 'scope1',getPersona:()=> '测试人格',invoke:async prompt=>{prompts.push(prompt);calls++;return response(calls===2?'skip':'reply')}})
 try{
  await assert.rejects(w.execute({action:'start'}),/确认/)
  let state=await w.execute({action:'start',confirmModelUse:true});assert.equal(state.active,true);assert.equal(state.fullLifeMode,false);assert.equal(state.productionIsolated,false)
  state=await w.execute({action:'dm',text:'测试来信\n第二行'});assert.equal(calls,1);assert.equal(state.report.received[0].text,'测试来信\n第二行');assert.match(prompts[0],/测试来信/);assert.match(prompts[0],/测试人格/)
  assert.equal(state.report.decisions[0].result.action,'reply');assert.deepEqual(state.report.confirmed,['真实模型夹具生成内容'])
  state=await w.execute({action:'duplicate'});assert.equal(calls,1);assert.equal(state.report.confirmed.length,1)
  state=await w.execute({action:'comment',text:'测试评论'});assert.equal(calls,2);assert.equal(state.report.decisions.at(-1).result.action,'skip');assert.equal(state.report.commentConfirmed.length,0)
  state=await w.execute({action:'at',text:'@模拟鱼 独特提及文本'});assert.equal(calls,3);assert.match(prompts.at(-1),/独特提及文本/);assert.equal(state.report.commentConfirmed.length,1)
  state=await w.execute({action:'pause-replies'});state=await w.execute({action:'dm',text:'暂停期间来信'});assert.equal(calls,3)
  state=await w.execute({action:'resume-replies'});assert.equal(calls,4);assert.equal(state.report.confirmed.length,2)
  state=await w.execute({action:'stop'});assert.equal(state.active,false);assert.equal((await w.status()).report,undefined)
 }finally{assert.equal(await w.closeAndWait(),true)}
})
test('scope switch invalidates active model result; concurrent operation and stale data are rejected',{timeout:15000},async()=>{
 let scope='old',release,started;const entered=new Promise(r=>started=r),gate=new Promise(r=>release=r)
 const w=createDevelopmentSocialWorkbench({getScope:()=>scope,getPersona:()=>'',invoke:async()=>{started();await gate;return response()}})
 try{
  await w.execute({action:'start',confirmModelUse:true})
  const turn=w.execute({action:'dm',text:'OLD_PRIVATE_FIXTURE'});const rejected=assert.rejects(turn,/账号或宿主状态已变化/)
  await entered;await assert.rejects(w.execute({action:'stop'}),/尚未结算/)
  scope='new';const state=await w.status();assert.equal(state.active,false);assert.doesNotMatch(JSON.stringify(state),/OLD_PRIVATE_FIXTURE/)
  release();await rejected;assert.equal((await w.status()).active,false)
 }finally{release?.();assert.equal(await w.closeAndWait(),true)}
})
test('terminal close waits for admitted operation and does not re-open workbench',{timeout:15000},async()=>{
 let release,started;const entered=new Promise(r=>started=r),gate=new Promise(r=>release=r)
 const w=createDevelopmentSocialWorkbench({getScope:()=> 'scope',getPersona:()=>'',invoke:async()=>{started();await gate;return response()}})
 await w.execute({action:'start',confirmModelUse:true});const turn=w.execute({action:'dm',text:'fixture'});const rejected=assert.rejects(turn,/账号或宿主状态已变化/)
 await entered;let done=false;const close=w.closeAndWait().then(x=>{done=true;return x});await new Promise(r=>setImmediate(r));assert.equal(done,false)
 release();await rejected;assert.equal(await close,true);await assert.rejects(w.execute({action:'start',confirmModelUse:true}),/已关闭/)
})
