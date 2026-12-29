import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {runInNewContext} from 'node:vm'
import {createHostModelVerification,createHostSourceFingerprint} from '../lib/host-model-verification.mjs'
import {createFirstStart} from '../lib/first-start.mjs'
import {systemHealthSnapshot} from '../lib/system-health-projection.mjs'

const low={provider:'fixture',model:'chosen',reasoningEffort:'low'},high={...low,reasoningEffort:'high'}
function temporary(t){
  const home=mkdtempSync(join(tmpdir(),'mobile-recovery-'))
  t.after(()=>rmSync(home,{recursive:true,force:true}))
  return home
}
test('completed guide survives catalog churn, reopening and explicit repair of just one effort',async t=>{
  const home=temporary(t),stateDir=join(home,'proof'),credentialPath=join(home,'fixture.json')
  const profile=join(home,'profiles','desktop'),proof=join(stateDir,'host-model-verified-v1.json')
  mkdirSync(profile,{recursive:true})
  writeFileSync(credentialPath,'{"local":true}')
  const write=models=>writeFileSync(join(profile,'cordis.patch.yml'),JSON.stringify([
    {id:'llm-pi-ai',config:{providers:{fixture:{models}}}}
  ]))
  const chosen={id:'chosen',contextWindow:8192}
  write([chosen])
  const reopen=()=>{
    const host={}
    const v=createHostModelVerification({stateDir,getHost:()=>host,fingerprint:createHostSourceFingerprint(home)})
    const gate=createFirstStart({stateDir,credentialPath,hostVerification:()=>({
      available:true,verified:v.has(low),proofStatus:v.describe(low),proofReason:v.explainMissing(low)
    })})
    return {v,gate}
  }
  let {v,gate}=reopen()
  gate.markWelcome()
  gate.verifyBili()
  let probes=0
  const probe=async()=>{probes++}
  await v.verify(low,probe)
  await v.verify(high,probe)
  gate.complete([])
  gate.finishGuide({revision:gate.status().guideRevision,confirm:'FINISH_GUIDE'},{semanticReady:true})
  const original=readFileSync(proof)
  for(let n=0;n<8;n++){
    const other={id:'other-'+n}
    write(n%2?[chosen,other]:[other,chosen])
    assert.equal(gate.status().runtimeReady,true)
    ;({v,gate}=reopen())
    assert.equal(v.has(high),true)
    assert.equal(gate.status().runtimeReady,true)
    assert.equal(gate.status().hostModelProofReason,'')
  }
  write([chosen,chosen])
  assert.equal(gate.status().hostModelProofReason,'catalog-invalid')
  assert.equal(gate.status().runtimeReady,false)
  await assert.rejects(v.verify(low,probe),/模型清单/)
  write([{...chosen,contextWindow:16384}])
  assert.equal(gate.status().hostModelProofReason,'source-mismatch')
  assert.equal(gate.status().runtimeReady,false)
  assert.equal(gate.status().welcomeCompleted,true)
  assert.equal(gate.status().guideRequired,false)
  assert.equal(gate.status().biliVerified,true)
  assert.deepEqual(readFileSync(proof),original)
  assert.equal(probes,2)
  await v.verify(low,probe)
  const restored=reopen()
  assert.equal(restored.gate.status().runtimeReady,true)
  assert.equal(restored.v.has(high),false)
  assert.equal(restored.v.describe(high),'other-effort')
  assert.equal(restored.v.explainMissing(high),'source-mismatch')
  assert.equal(probes,3)
})
test('opaque service proof is temporary and unknown reason text cannot enter onboarding',async t=>{
  const stateDir=temporary(t),host={}
  const open=()=>createHostModelVerification({stateDir,getHost:()=>host,fingerprint:()=>''})
  const v=open()
  assert.equal(v.explainMissing(low),'source-unavailable')
  await v.verify(low,async()=>{})
  assert.equal(v.has(low),true)
  assert.equal(open().has(low),false)
  const status=native=>createFirstStart({stateDir,credentialPath:join(stateDir,'absent'),hostVerification:()=>native}).status()
  for(const native of [{available:true,proofReason:'untrusted'},{available:false,proofReason:'source-mismatch'},
    {available:true,verified:true,proofReason:'catalog-invalid'}])assert.equal(status(native).hostModelProofReason,'')
})
test('history summary prioritizes live restrictions and never guesses channel counts',()=>{
  const js=readFileSync(new URL('../lib/management-console.js',import.meta.url),'utf8')
  const start=js.indexOf('const healthSummary='),end=js.indexOf("$('life-health-fold').addEventListener",start)
  assert.ok(start>=0&&end>start)
  const summary=runInNewContext(js.slice(start,end)+'\nhealthSummary')
  const send={channels:{dm:{uncertain:11},comment:{uncertain:11}}}
  const issue=systemHealthSnapshot({send}).issues.find(i=>i.id==='send')
  assert.deepEqual(issue.counts,{dm:11,comment:11})
  assert.equal(summary([issue]),'历史回执待核实 · 私信 11 / 评论 11')
  assert.match(issue.detail,/不代表当前账号受限/)
  const restriction=systemHealthSnapshot({send,dmRestriction:{blocked:true,observed:true,platformCode:137014}}).issues.find(i=>i.id==='platform-dm-send')
  assert.ok(summary([issue,restriction]).startsWith(restriction.title))
  assert.match(summary([issue,{severity:'warning',title:'普通提醒'},{severity:'critical',title:'调度停止'}]),/^调度停止/)
  const legacy=systemHealthSnapshot({send:{unknown:2}}).issues.find(i=>i.id==='send')
  assert.equal(summary([legacy]),'历史回执待核实')
})
test('revoking platform scope clears the feed and rejects a late response after reopening',async()=>{
  const js=readFileSync(new URL('../lib/management-console.js',import.meta.url),'utf8')
  const slice=(start,end)=>js.slice(js.indexOf(start),js.indexOf(end,js.indexOf(start)))
  const fields=new Map(),requests=[]
  const $=id=>{
    if(!fields.has(id))fields.set(id,{dataset:{},replaceChildren(){this.empty=true}})
    return fields.get(id)
  }
  const onboarding={ready:true,capabilities:{active:{persona:true}}}
  const api=runInNewContext(slice('let liveScope=','// UI-only dual-layer palette')+
    slice('const syncSharedLifeBanner=','// Managed SSE stream below')+
    '\n;({refreshLiveNow,syncSharedLifeBanner})',{
    $,onboarding,platformUIReady:state=>state.ready,active:'life',document:{querySelector:()=>null},
    request:()=>new Promise(resolve=>requests.push(resolve))
  })
  const pending=api.refreshLiveNow()
  onboarding.ready=false
  api.syncSharedLifeBanner()
  assert.equal($('life-now-recent').empty,true)
  onboarding.ready=true
  api.syncSharedLifeBanner()
  const current=api.refreshLiveNow()
  assert.equal(requests.length,2)
  requests[1]({active:[{title:'新活动'}],recent:[]})
  await current
  requests[0]({active:[{title:'过期活动'}],recent:[]})
  await pending
  assert.equal($('life-now-title').textContent,'新活动')
})
