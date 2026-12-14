import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs'
import {rm} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {Readable} from 'node:stream'
import {apply} from '../index.js'

import {mkdirSync} from 'node:fs'

function fixture({saved={},hostSettings=null}={}){
  const root=mkdtempSync(join(tmpdir(),'bili281-legacy-config-'))
  const home=join(root,'bili-duty');mkdirSync(home,{recursive:true})
  const file=join(home,'config.json')
  writeFileSync(file,JSON.stringify({masterEnabled:false,dmWatch:false,commentAtEnabled:false,commentWatchReplies:false,...saved}))
  let route
  const disposers=[]
  const ctx={
    get:k=>k==='dshHomePath'?(...parts)=>join(root,...parts):undefined,
    logger:{info(){},warn(){},error(){}},tools:{register(){}},
    connection:{requestRejection(){},admit(){return {peer:{principal:{kind:'owner'}}}}},webServer:{register(spec){route=spec;return {dispose(){}}}},
    settings:{describe:()=>hostSettings?[{value:{perDay:50,mentionName:'',overlayMcp:true,...hostSettings},user:hostSettings}]:[]},
    effect(fn){
      const resource=fn()
      if(typeof resource==='function')disposers.push(resource)
      else if(typeof resource?.dispose==='function')disposers.push(()=>resource.dispose())
      return resource
    },
  }
  const close=async()=>{
    // Dispose registered host effects before deleting the fixture's home.
    // Some effects schedule account/vision bookkeeping writes asynchronously.
    for(const dispose of disposers.reverse()){
      try{await dispose()}catch{/* a best-effort host cleanup hook */}
    }
    // Do not ignore incomplete cleanup: bounded retries allow in-flight writes
    // to settle on Linux CI, and still fail the test if the folder persists.
    await rm(root,{recursive:true,force:true,maxRetries:10,retryDelay:150})
  }
  try{apply(ctx,{});assert.ok(route?.handler,'Plugin must install config HTTP route')}
  catch(e){rmSync(root,{recursive:true,force:true,maxRetries:10,retryDelay:150});throw e}
  async function request(method,path,body){
    const req=Readable.from(body!==undefined?[Buffer.from(JSON.stringify(body))]:[])
    req.method=method;req.url=path;req.headers={host:'localhost'}
    let status=200,response=''
    const res={writeHead(code){status=code},end(str){response=String(str||'')}}
    await route.handler(req,res)
    return {status,body:JSON.parse(response)}
  }
  return {request,file,close}
}

test('升级以前保存的 2/15 分钟旧值不阻断插件激活或管理页',async()=>{
 const fx=fixture({saved:{dmWatchMinutes:2,dmQuietMaxMinutes:15}})
 try{
  const before=readFileSync(fx.file,'utf8')
  const {status,body}=await fx.request('GET','/api/bili-duty/config')
  assert.equal(status,200)
  assert.equal(body.config.dmWatchMinutes,5)
  assert.equal(body.config.dmQuietMaxMinutes,15)
  assert.equal(readFileSync(fx.file,'utf8'),before,'Do not rewrite legacy file on boot or read')
  const invalid=await fx.request('POST','/api/bili-duty/config',{dmWatchMinutes:2})
  assert.notEqual(invalid.body?.config?.dmWatchMinutes,2,'Explicit user write must not bypass 5-minute floor')
  assert.equal(readFileSync(fx.file,'utf8'),before,'Rejected update must not alter old config')
 }finally{await fx.close()}
})

test('以前保存的 1/1 分钟旧值安全提升生效值到 5/5 不污染存档',async()=>{
 const fx=fixture({saved:{dmWatchMinutes:1,dmQuietMaxMinutes:1}})
 try{
  const before=readFileSync(fx.file,'utf8')
  const {body}=await fx.request('GET','/api/bili-duty/config')
  assert.equal(body.config.dmWatchMinutes,5)
  assert.equal(body.config.dmQuietMaxMinutes,5)
  assert.equal(readFileSync(fx.file,'utf8'),before)
 }finally{await fx.close()}
})

test('已有合法设置 5/15 不被改变，主动保存合法设置成功',async()=>{
 const fx=fixture({saved:{dmWatchMinutes:5,dmQuietMaxMinutes:15}})
 try{
  const {body}=await fx.request('GET','/api/bili-duty/config')
  assert.equal(body.config.dmWatchMinutes,5)
  assert.equal(body.config.dmQuietMaxMinutes,15)
  const accepted=await fx.request('POST','/api/bili-duty/config',{dmWatchMinutes:5,dmQuietMaxMinutes:20})
  assert.equal(accepted.body?.config?.dmQuietMaxMinutes,20)
 }finally{await fx.close()}
})

test('旧 DSH 宿主设置 2/2 也能在加载时安全归一化',async()=>{
 const fx=fixture({hostSettings:{dmWatchMinutes:2,dmQuietMaxMinutes:2}})
 try{
  const {body}=await fx.request('GET','/api/bili-duty/config')
  assert.equal(body.config.dmWatchMinutes,5)
  assert.equal(body.config.dmQuietMaxMinutes,5)
 }finally{await fx.close()}
})

// PR #26: verify grouped settings independently without adopting a new
// permission default or changing the existing global follow authorization.
test('legacy video settings save can toggle DM follow independently and read back disk and API',async()=>{
 const fx=fixture({saved:{dmFollowAutonomyEnabled:true,agentFollowEnabled:false}})
 try{
  for(const enabled of [false,true]){
   const saved=await fx.request('POST','/api/bili-duty/config',{dmFollowAutonomyEnabled:enabled,autoFavoriteVisibility:'private'})
   assert.equal(saved.status,200,saved.body.error);assert.equal(saved.body.localVerified,true)
   const current=await fx.request('GET','/api/bili-duty/config');assert.equal(current.status,200)
   for(const config of [current.body.config,JSON.parse(readFileSync(fx.file,'utf8'))]){
    assert.equal(config.dmFollowAutonomyEnabled,enabled);assert.equal(config.autoFavoriteVisibility,'private');assert.equal(config.agentFollowEnabled,false)
   }
  }
 }finally{await fx.close()}
})
test('legacy missing DM follow uses approved default; explicit native setting and saved local setting keep original precedence',async()=>{
 for(const [saved,hostSettings,expected] of [
  [{},null,true],[{}, {dmFollowAutonomyEnabled:true},true],
  [{dmFollowAutonomyEnabled:false,_set:['dmFollowAutonomyEnabled']},{dmFollowAutonomyEnabled:true},false],
  [{dmFollowAutonomyEnabled:false},{dmFollowAutonomyEnabled:true},false],
  [{dmFollowAutonomyEnabled:true},null,true]
 ]){
  const fx=fixture({saved,hostSettings})
  try{const before=readFileSync(fx.file,'utf8');const current=await fx.request('GET','/api/bili-duty/config');assert.equal(current.status,200);assert.equal(current.body.config.dmFollowAutonomyEnabled,expected);assert.equal(readFileSync(fx.file,'utf8'),before)}finally{await fx.close()}
 }
})
