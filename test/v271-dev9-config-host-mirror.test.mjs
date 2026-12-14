import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {Readable} from 'node:stream'
import {apply,Config} from '../index.js'
import {apply as applyReady} from './helpers/ready-host.mjs'

async function fixture(t,{hostMode='none',ready=false,home=mkdtempSync(join(tmpdir(),'dev9-host-save-')),nativeDefaults={}}={}){
  t.after(()=>rmSync(home,{recursive:true,force:true}))
  let handler,stopped
  const cleanups=[]
  const user={};let updates=0
  const settings={
    describe(){return hostMode==='none'?[]:[{ns:'dafeiyu-life',revision:1,user:{...user},value:{perDay:10,mentionName:'',overlayMcp:false,...nativeDefaults,...user}}]},
    async update(ns,patch){assert.equal(ns,'dafeiyu-life');updates++;if(hostMode==='stale')return;Object.assign(user,patch)}
  }
  const register=ready?applyReady:apply
  register({get:key=>key==='dshHomePath'?(...parts)=>join(home,...parts):undefined,
    agents:{list:()=>[]},logger:{info(){},warn(){}},tools:{register(){}},connection:{requestRejection(){},admit(){return {peer:{principal:{kind:'owner'}}}}},webServer:{register(x){handler=x.handler;return {dispose(){}}}},effect:callback=>{const v=callback();if(typeof v==='function')cleanups.push(v);else if(v?.dispose)cleanups.push(()=>v.dispose());return v},settings},{})
  async function call(method,path,body){
    const req=Readable.from(body?[Buffer.from(JSON.stringify(body))]:[])
    req.method=method;req.url='/api/bili-duty/'+path;req.headers={host:'127.0.0.1:8855',origin:'http://127.0.0.1:8855'}
    let status,bodyText=''
    await handler(req,{writeHead(code){status=code},end(value){bodyText=String(value||'')}})
    return {status,data:JSON.parse(bodyText)}
  }
  const stop=()=>stopped??=Promise.allSettled([...cleanups].reverse().map(fn=>{try{return fn()}catch(e){return Promise.reject(e)}}))
  return {call,home,stop,updates:()=>updates}
}
async function saveChangedMemory(app){
  const initial=await app.call('GET','onboarding/quick/options')
  assert.equal(initial.status,200)
  const m=initial.data.memory
  const command={kind:'memory',choice:'curious',revision:m.revision,previewOnly:false,confirm:'APPLY_QUICK_MEMORY'}
  return {response:await app.call('POST','onboarding/quick/save',command),before:m}
}

test('宿主完全不可写：本地文件和运行配置回读一致，原生镜像明确未同步',async t=>{
  const app=await fixture(t,{hostMode:'none'}),{response,before}=await saveChangedMemory(app)
  assert.equal(response.status,200)
  assert.equal(response.data.localVerified,true)
  assert.equal(response.data.host.ok,false)
  assert.equal(response.data.host.role,'optional-native-mirror')
  assert.match(response.data.host.error,/没有可写/)
  const after=(await app.call('GET','config')).data.config
  assert.equal(after.mainSessionMemoryEnabled,true)
  assert.equal(after.mainSessionMemoryHalfLifeDays,45)
  assert.equal(after.mainSessionReflectionAuto,true)
})

test('宿主更新接口成功但用户层没有变化：不伪称已同步，也不丢本地配置',async t=>{
  const app=await fixture(t,{hostMode:'stale'}),{response,before}=await saveChangedMemory(app)
  assert.equal(response.status,200)
  assert.equal(response.data.localVerified,true)
  assert.equal(response.data.host.ok,false)
  assert.ok(app.updates()>=1)
  assert.match(response.data.host.error,/读回来还是旧值/)
  const after=(await app.call('GET','config')).data.config
  assert.equal(after.mainSessionMemoryEnabled,true)
  assert.equal(after.mainSessionMemoryHalfLifeDays,45)
})

test('宿主镜像更新且回读成功：本地确认和宿主确认均真实',async t=>{
  const app=await fixture(t,{hostMode:'success'}),{response}=await saveChangedMemory(app)
  assert.equal(response.status,200)
  assert.equal(response.data.localVerified,true)
  assert.equal(response.data.host.ok,true)
  assert.ok(app.updates()>=1)
})

for(const hostMode of ['none','stale','success'])test(`configuration readback retains explicitly saved DM follow and memory quota (${hostMode})`,async t=>{
  const app=await fixture(t,{hostMode})
  const initial=(await app.call('GET','config')).data.config
  assert.equal(initial.dmFollowAutonomyEnabled,true,'approved missing-field default is enabled')
  assert.equal(initial.videoAgentMinIntervalMinutes,20)
  assert.equal(initial.videoAgentReadTargetPerRound,5)
  assert.equal(initial.videoAgentPickTargetPerRound,5)
  for(const value of [true,false]){
    const response=await app.call('POST','config',{dmFollowAutonomyEnabled:value,mainSessionMemoryDailyQuota:37})
    assert.equal(response.status,200,JSON.stringify(response.data))
    assert.equal(response.data.localVerified,true)
    const stored=JSON.parse(readFileSync(join(app.home,'bili-duty','config.json'),'utf8'))
    assert.equal(stored.dmFollowAutonomyEnabled,value)
    assert.equal(stored.mainSessionMemoryDailyQuota,37)
    const after=(await app.call('GET','config')).data.config
    assert.equal(after.dmFollowAutonomyEnabled,value)
    assert.equal(after.mainSessionMemoryDailyQuota,37)
    assert.equal(after.agentFollowEnabled,initial.agentFollowEnabled)
  }
})

test('all registered config POST fields have a normalization default',()=>{
  const source=readFileSync(new URL('../index.js',import.meta.url),'utf8')
  const defaults=source.split('const DEFAULTS = {')[1].split('// Retire the historical report-DM')[0]
  const route=source.split("if (req.method === 'POST' && path === '/api/bili-duty/config')")[1]
  const fields=route.split('for (const k of [')[1].split(']) {')[0]
  const keys=[...fields.matchAll(/'([A-Za-z]\w*)'/g)].map(x=>x[1])
  assert.ok(keys.length>100)
  const missing=keys.filter(k=>!new RegExp('\\b'+k+'\\s*:').test(defaults))
  assert.deepEqual(missing,[])
})


test('actual versioned Life settings route persists all three custom video parameters while paused',async t=>{
  const app=await fixture(t,{ready:true})
  const before=await app.call('GET','life-agent/settings-v2')
  assert.equal(before.status,200,JSON.stringify(before.data))
  const response=await app.call('POST','life-agent/settings-v2',{schemaVersion:2,revision:before.data.settings.revision,mode:'off',pace:'custom',videoAgentMinIntervalMinutes:75,videoAgentReadTargetPerRound:4,videoAgentPickTargetPerRound:0,previewOnly:false,confirm:'APPLY_LIFE_SETTINGS_V2'})
  assert.equal(response.status,200,JSON.stringify(response.data))
  const stored=JSON.parse(readFileSync(join(app.home,'bili-duty','config.json'),'utf8'))
  const after=(await app.call('GET','life-agent/settings-v2')).data.settings
  for(const [key,value] of Object.entries({videoAgentMinIntervalMinutes:75,videoAgentReadTargetPerRound:4,videoAgentPickTargetPerRound:0})){
    assert.equal(stored[key],value);assert.equal(after.budget[key],value)
  }
  assert.equal(after.mode,'off')
})


// PR #26: adapt the accepted missing-default/save/readback fix to the project's
// approved default-on candidate policy; the independent follow/master gates remain.
test('PR26 native schema and runtime both default on; unrelated video save and restart retain defaults',async t=>{
  assert.equal(Config.dict.dmFollowAutonomyEnabled.meta.default,true)
  assert.equal(Config({}).dmFollowAutonomyEnabled.get(),true)
  for(const hostMode of ['none','success']){
    const app=await fixture(t,{hostMode,ready:true,nativeDefaults:{dmFollowAutonomyEnabled:true}})
    const before=(await app.call('GET','config')).data.config
    assert.equal(before.dmFollowAutonomyEnabled,true)
    const settings=(await app.call('GET','life-agent/settings-v2')).data.settings
    const r=await app.call('POST','life-agent/settings-v2',{schemaVersion:2,revision:settings.revision,mode:'off',pace:'custom',videoAgentMinIntervalMinutes:75,videoAgentReadTargetPerRound:4,videoAgentPickTargetPerRound:2,previewOnly:false,confirm:'APPLY_LIFE_SETTINGS_V2'})
    assert.equal(r.status,200,JSON.stringify(r.data))
    const path=join(app.home,'bili-duty','config.json'),stored=JSON.parse(readFileSync(path,'utf8'))
    assert.equal(stored.dmFollowAutonomyEnabled,true);assert.ok(!stored._set?.includes('dmFollowAutonomyEnabled'))
    const stopped=await app.stop();assert.ok(stopped.some(x=>x.status==='fulfilled'&&x.value?.released===true),JSON.stringify(stopped))
    const restarted=await fixture(t,{home:app.home,hostMode,nativeDefaults:{dmFollowAutonomyEnabled:true}})
    const after=(await restarted.call('GET','config')).data.config
    assert.equal(after.dmFollowAutonomyEnabled,true);assert.equal(after.videoAgentMinIntervalMinutes,75);assert.equal(after.videoAgentReadTargetPerRound,4);assert.equal(after.videoAgentPickTargetPerRound,2)
    for(const enabled of [true,false]){
      const saved=await restarted.call('POST','config',{dmFollowAutonomyEnabled:enabled})
      assert.equal(saved.status,200,JSON.stringify(saved.data));assert.equal((await restarted.call('GET','config')).data.config.dmFollowAutonomyEnabled,enabled)
      const disk=JSON.parse(readFileSync(path,'utf8'));assert.equal(disk.dmFollowAutonomyEnabled,enabled);assert.ok(disk._set.includes('dmFollowAutonomyEnabled'))
    }
    await restarted.stop();
    const afterOff=await fixture(t,{home:app.home,hostMode,nativeDefaults:{dmFollowAutonomyEnabled:true}});
    assert.equal((await afterOff.call('GET','config')).data.config.dmFollowAutonomyEnabled,false,'explicit off survives another restart');
  }
})
