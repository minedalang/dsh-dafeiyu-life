import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {Readable} from 'node:stream'
import {runInNewContext} from 'node:vm'
import {apply} from '../index.js'
import {defaultVisionMode,applyVisionModeDefault,resolveVisionModelRoute} from '../lib/vision-model-route.mjs'
import {isGoLocalEngineRuntime,isDshaLocalEngineRuntime,isMobileLocalEngineRuntime,mobileLocalManagementMode} from '../lib/management-host-auth.mjs'

const native='independent_native',remote='independent_dsh',local='independent_local'
const source=readFileSync(new URL('../index.js',import.meta.url),'utf8')

test('only the actual Go local host prefers remote vision; desktop and Go remote client keep the host default',()=>{
  assert.equal(defaultVisionMode(isGoLocalEngineRuntime({platform:'linux',env:{DSH_GO_RUNTIME_ROOT:'/data/go'}})),remote)
  for(const [platform,env] of [['win32',{DSH_GO_RUNTIME_ROOT:'/data/go'}],['linux',{}],['linux',{DSH_GO_RUNTIME_ROOT:'invalid'}]])
    assert.equal(defaultVisionMode(isGoLocalEngineRuntime({platform,env})),native)
  const initial={visionMode:native,visionEnabled:false,visionLocalModel:''}
  assert.equal(applyVisionModeDefault({...initial},{goLocal:true}).visionMode,remote)
  assert.equal(applyVisionModeDefault({...initial},{goLocal:false}).visionMode,native)
  for(const cfg of [{...initial,visionEnabled:true},{...initial,visionLocalModel:'qwen3.5-2b'},{...initial,visionMode:local},{...initial,visionMode:remote}])
    assert.equal(applyVisionModeDefault({...cfg},{goLocal:true}).visionMode,cfg.visionMode)
  assert.equal(applyVisionModeDefault({...initial},{goLocal:true,explicit:true}).visionMode,native)
  const updated=applyVisionModeDefault({...initial,pluginDefaultModelProvider:'p',pluginDefaultModelId:'m'},{goLocal:true})
  assert.equal(updated.visionEnabled,false)
  assert.equal(resolveVisionModelRoute(updated).mode,remote)
  assert.equal(resolveVisionModelRoute(updated).model,'m')
})

async function hostConfig({go,dsha,existing,hostRow}){
  const home=mkdtempSync(join(tmpdir(),'go-vision-default-')),state=join(home,'bili-duty'),disposers=[]
  const old=process.env.DSH_GO_RUNTIME_ROOT,proof=process.env.DSHA_MANAGED_PACKAGE_PROOFS_SHA256
  const archDescriptor=Object.getOwnPropertyDescriptor(process,'arch'),platformDescriptor=Object.getOwnPropertyDescriptor(process,'platform')
  if(dsha){Object.defineProperty(process,'arch',{...archDescriptor,value:'arm64'});Object.defineProperty(process,'platform',{...platformDescriptor,value:'linux'});process.env.DSHA_MANAGED_PACKAGE_PROOFS_SHA256='a'.repeat(64)}else delete process.env.DSHA_MANAGED_PACKAGE_PROOFS_SHA256
  if(go)process.env.DSH_GO_RUNTIME_ROOT='/fixture/go';else delete process.env.DSH_GO_RUNTIME_ROOT
  let handler
  try{
    if(existing){mkdirSync(state,{recursive:true});writeFileSync(join(state,'config.json'),JSON.stringify(existing))}
    const ctx={get:k=>k==='dshHomePath'?(...parts)=>join(home,...parts):undefined,
      logger:{info(){},warn(){}},agents:{list:()=>[]},tools:{register(){}},slots:{register(){},inject(){}},
      connection:{requestRejection(){},admit(){return {peer:{principal:{kind:'owner'}}}}},webServer:{register(route){handler=route.handler;return {dispose(){}}}},
      settings:{describe:()=>hostRow?[hostRow]:[]},effect(fn){const result=fn();if(typeof result==='function')disposers.push(result);else if(result?.dispose)disposers.push(()=>result.dispose());return result}}
    apply(ctx,{masterEnabled:false})
    const req=Readable.from([]);req.method='GET';req.url='/api/bili-duty/config';req.headers={host:'localhost'}
    let code,payload;await handler(req,{writeHead(n){code=n},end(x){payload=JSON.parse(x)}})
    assert.equal(code,200);return {cfg:payload.config,stored:JSON.parse(readFileSync(join(state,'config.json'),'utf8'))}
  }finally{
    for(const dispose of disposers.reverse())try{await dispose()}catch{}
    if(old===undefined)delete process.env.DSH_GO_RUNTIME_ROOT;else process.env.DSH_GO_RUNTIME_ROOT=old
    Object.defineProperty(process,'arch',archDescriptor);Object.defineProperty(process,'platform',platformDescriptor)
    if(proof===undefined)delete process.env.DSHA_MANAGED_PACKAGE_PROOFS_SHA256;else process.env.DSHA_MANAGED_PACKAGE_PROOFS_SHA256=proof
    rmSync(home,{recursive:true,force:true})
  }
}
test('actual host config API: Go fresh default, untouched old default, explicit choice and desktop',async()=>{
  const go=process.platform==='linux'
  const fresh=await hostConfig({go});assert.equal(fresh.cfg.visionMode,go?remote:native);assert.equal(fresh.stored.visionMode,go?remote:native);assert.equal(fresh.cfg.visionEnabled,false)
  const old={_set:[],visionMode:native,visionEnabled:false,visionLocalModel:''}
  assert.equal((await hostConfig({go,existing:old})).cfg.visionMode,go?remote:native)
  assert.equal((await hostConfig({go,existing:{...old,_set:['visionMode']}})).cfg.visionMode,native)
  assert.equal((await hostConfig({go,existing:{...old,visionLocalModel:'qwen3.5-2b'}})).cfg.visionMode,native)
  assert.equal((await hostConfig({go,existing:{...old,visionEnabled:true}})).cfg.visionMode,native)
  const hostRow={value:{perDay:50,mentionName:'',overlayMcp:true,visionMode:native},user:{visionMode:native}}
  assert.equal((await hostConfig({go,existing:old,hostRow})).cfg.visionMode,native)
  assert.equal((await hostConfig({go:false})).cfg.visionMode,native)
})

const start=source.indexOf('    perform:async(action)=>{',source.indexOf('const ownerCommentAgent=createOwnerCommentAgent'))
const end=source.indexOf('    sendReply:async(',start)
assert.ok(start>=0&&end>start)
const performSource=source.slice(start,end)
function commentWatch({change}={}){
  let account='original',epoch=1,tier='friend',observed=0,queued=0,dispatches=0
  const context={cfg:{masterEnabled:true,dmOwnerUid:'owner',friendDirectory:'[]'},refreshCfg(){},hasCredential:()=>true,socialTier:()=>tier,
    trustedLifeAccountTag:()=>account,accountBinding:{generation:()=>epoch,status:()=>({blocked:false})},
    executeWatchVideo:async(args,options)=>{assert.equal(options?.readCurrent?.(),true);dispatches++;if(change==='account'){account='next';epoch++}if(change==='role')tier='stranger';if(change)assert.equal(options.readCurrent(),false);return {ok:true}},
    summarizeOwnerVideoExploration:()=>({ok:true,evidence:{level:'metadata'}}),parseMaybeJson:x=>x,
    observedVideoFromRead:({accountTag})=>{assert.equal(accountTag,'original');observed++;return {ok:true}},
    lifeOpportunities:{beginVideoObservation:()=>{queued++;return {ok:true,id:'test'}}},lifeAgentEvents:{offer(){}}}
  const perform=runInNewContext(`({${performSource}}).perform`,context)
  return {perform,counts:()=>({observed,queued,dispatches})}
}
test('public comment watch and invitation retain current account and role, suppress stale observations without losing valid reads',async()=>{
  for(const type of ['watch_now','social_invite'])for(const change of [undefined,'account','role']){
    const m=commentWatch({change}),result=await m.perform({type,actorUid:'friend',bvid:'BV1234567890',messageId:'1'})
    assert.equal(result.ok,!change,`${type}/${change}`)
    assert.deepEqual(m.counts(),{observed:change?0:1,queued:change?0:1,dispatches:1})
  }
})

 test('native Android engine is eligible for the same vision preference but not Go Linux installer classification',()=>{
  const android={platform:'android',env:{}};const go={platform:'linux',env:{DSH_GO_RUNTIME_ROOT:'/fixture'}};const unknown={platform:'linux',env:{}}
  assert.equal(isGoLocalEngineRuntime(android),false);assert.equal(isMobileLocalEngineRuntime(android),true)
  assert.equal(defaultVisionMode(isMobileLocalEngineRuntime(android)),remote)
  const req={socket:{remoteAddress:'127.0.0.1'},headers:{'x-dsh-go-runtime-root':'/fake'}}
  assert.equal(mobileLocalManagementMode(req,android),'android-local-engine');assert.equal(mobileLocalManagementMode(req,go),'go-local-engine');assert.equal(mobileLocalManagementMode(req,unknown),'unknown')
  assert.equal(mobileLocalManagementMode({...req,socket:{remoteAddress:'192.0.2.1'}},android),'unknown')
 })

 test('DSHA guest marker opts into mobile vision only on Linux ARM64, not desktop or arbitrary PRoot',()=>{
  const dsha={platform:'linux',arch:'arm64',env:{DSHA_MANAGED_PACKAGE_PROOFS_SHA256:'a'.repeat(64)}}
  assert.equal(isDshaLocalEngineRuntime(dsha),true);assert.equal(isGoLocalEngineRuntime(dsha),false)
  assert.equal(defaultVisionMode(isMobileLocalEngineRuntime(dsha)),remote)
  for(const row of [{...dsha,arch:'x64'},{...dsha,platform:'win32'},{...dsha,env:{}},{...dsha,env:{DSHA_MANAGED_PACKAGE_PROOFS_SHA256:'bad'}},{...dsha,env:{PROOT_L2S_DIR:'/fake'}}])assert.equal(isDshaLocalEngineRuntime(row),false)
  assert.equal(mobileLocalManagementMode({socket:{remoteAddress:'127.0.0.1'}},dsha),'dsha-local-engine')
  assert.equal(mobileLocalManagementMode({socket:{remoteAddress:'192.0.2.1'}},dsha),'unknown')
 })

test('DSHA actual config API prefers remote vision but preserves explicitly chosen local model',async()=>{
  const fresh=await hostConfig({dsha:true});assert.equal(fresh.cfg.visionMode,remote);assert.equal(fresh.stored.visionMode,remote);assert.equal(fresh.cfg.visionEnabled,false)
  const existing={_set:['visionMode'],visionMode:native,visionEnabled:false,visionLocalModel:''}
  assert.equal((await hostConfig({dsha:true,existing})).cfg.visionMode,native)
})
