import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createPauseableHostModelWork,runHostModelText} from '../lib/host-model-call.mjs'
import {createModelRawDebug} from '../lib/model-raw-debug.mjs'
import {createInstanceWork,createInstanceShutdown} from '../lib/instance-shutdown.mjs'

const source=readFileSync(new URL('../index.js',import.meta.url),'utf8').replace(/\r\n/g,'\n')
const slice=(a,b)=>{const i=source.indexOf(a),j=source.indexOf(b,i);assert.ok(i>=0&&j>i);return source.slice(i,j)}
const deferred=()=>{let resolve;const promise=new Promise(r=>{resolve=r});return {promise,resolve}}
const route={provider:'fixture',model:'fixture'}
function fixture({ignoreAbort=false}={}){
  const started=deferred(),release=deferred();let closed=false,request
  const llm={async *stream(req){request=req;started.resolve();try{
    if(ignoreAbort)await release.promise
    else await Promise.race([release.promise,new Promise(resolve=>req.signal.addEventListener('abort',resolve,{once:true}))])
    yield {type:'text-delta',text:'late result'}
    yield {type:'finish',reason:{kind:'stop'}}
  }finally{closed=true}}}
  return {llm,started:started.promise,release:release.resolve,closed:()=>closed,signal:()=>request.signal}
}
function production(){
  const cfg={masterEnabled:true},pauseableHostModels=createPauseableHostModelWork(),instanceWork=createInstanceWork(),logs=[],files=[]
  const deps={cfg,rawModelDebug:createModelRawDebug({enabled:false}),trustedLifeAccountTag:()=>'0123456789abcdef',pauseableHostModels,instanceWork,runHostModelText,hostSelection:()=>route,withDefaultModelEffort:(_cfg,custom)=>custom,
    platformReady:()=>true,platformMessage:()=>'',syncRepliesPause:()=>{},interactionRepliesAllowed:()=>true,semanticIssue:()=>'',disasterPending:()=>false,integrationAvailable:()=>true,
    pauseFile:'fixture',writeFileSync:()=>files.push('paused'),rmSync:()=>files.push('resumed'),log:m=>logs.push(m)}
  const code='let lastPauseState=null;\n'+slice('  const syncPauseState =','  try { syncPauseState(true)')+slice('  const hostText =','  // UI model connection checks:')+'\nreturn {syncPauseState,hostText}'
  const api=new Function(...Object.keys(deps),code)(...Object.values(deps))
  return {...api,cfg,logs,files,instanceWork,pauseableHostModels}
}
test('actual production pause cancels plugin-owned model only, preserves explicit calls and permits new work after reopen',async()=>{
  const p=production(),auto=fixture(),manual=fixture()
  const a=p.hostText(auto.llm,'auto',route,100,10000,{cancelOnPause:true});const rejected=assert.rejects(a,/后台模型调用已请求取消/)
  const b=p.hostText(manual.llm,'manual',route,100,10000)
  await Promise.all([auto.started,manual.started]);p.cfg.masterEnabled=false;p.syncPauseState(true)
  assert.equal(auto.signal().aborted,true);assert.equal(manual.signal().aborted,false)
  await rejected;assert.equal(auto.closed(),true);assert.equal(p.files.at(-1),'paused');assert.equal(p.logs.length,1)
  p.syncPauseState();assert.equal(p.logs.length,1)
  assert.throws(()=>p.hostText(auto.llm,'new',route,100,10000,{cancelOnPause:true}),/不启动后台模型/)
  manual.release();assert.equal(await b,'late result')
  p.cfg.masterEnabled=true;p.syncPauseState();assert.equal(p.files.at(-1),'resumed')
  const fresh=fixture();const c=p.hostText(fresh.llm,'fresh',route,100,10000,{cancelOnPause:true});await fresh.started;fresh.release();assert.equal(await c,'late result')
})
test('provider ignoring abort cannot publish late output or falsely release the instance before stream closes',async()=>{
  const p=production(),f=fixture({ignoreAbort:true})
  const a=p.hostText(f.llm,'background',route,100,10000,{cancelOnPause:true});const rejected=assert.rejects(a,/后台模型调用已请求取消/)
  await f.started
  let released=false;const shutdown=createInstanceShutdown(()=>{released=true;return true})
  // Use the actual production participant registration, not a second stop implementation.
  const registration=slice("  instanceShutdown.register('admitted-work'", "  instanceShutdown.register('direct-children-snapshot'")
  new Function('instanceShutdown','instanceWork','pauseableHostModels',registration)(shutdown,p.instanceWork,p.pauseableHostModels)
  shutdown.seal();const stopping=shutdown.stop();assert.equal(f.signal().aborted,true);assert.equal(f.closed(),false);assert.equal(released,false)
  await Promise.resolve();assert.equal(released,false);f.release();await rejected;assert.equal(f.closed(),true);assert.equal((await stopping).released,true)
})
test('already aborted caller never dispatches a provider request',async()=>{
  const controller=new AbortController();controller.abort(Error('cancelled fixture'))
  let called=0;const llm={async *stream(){called++;yield {type:'finish',reason:{kind:'stop'}}}}
  await assert.rejects(runHostModelText({llm,custom:route,prompt:'fixture',signal:controller.signal}),/cancelled fixture/);assert.equal(called,0)
})
