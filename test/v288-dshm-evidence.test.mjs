import test from 'node:test'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {mkdtempSync,rmSync,existsSync,readFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import {createMobileReads} from '../lib/dshm-bili-read.mjs'
import {markMobileWatch} from '../lib/dshm-video-ledger.mjs'
import {dshmWorkerEnv} from '../lib/dshm-runtime.mjs'
const uid='4001',bvid='BV1ab411c7mD',target='912345678912345678'
function setup(t){
  const home=mkdtempSync(join(tmpdir(),'creator-'))
  t.after(()=>rmSync(home,{recursive:true,force:true}))
  const path=join(home,'video-actions.sqlite3')
  const state={active:true,agentFollowEnabled:true,autoFavoriteDelete:true,charges:0,calls:0,
    relation:()=>({mid:target,attribute:0}),folders:()=>({list:[]})}
  const client=createMobileReads({home,config:()=>state,active:()=>state.active,
    binding:{mobileReadScope:()=>({uid,cookie:'fixture',check(){}})},acquire(){state.charges++},
    get:async url=>{
      state.calls++
      const u=new URL(url)
      const data=({'/x/web-interface/nav':()=>({mid:uid,isLogin:true}),
        '/x/web-interface/view':()=>({bvid,aid:3,title:'鱼',owner:{mid:target,name:'甲'}}),
        '/x/relation':()=>{assert.equal(u.searchParams.get('fid'),target);return state.relation()},
        '/x/v3/fav/folder/created/list-all':()=>state.folders()})[u.pathname]()
      return {json:async()=>({code:0,data})}
    }})
  t.after(()=>client.shutdown())
  const mark=(status='挑中')=>markMobileWatch({home,uid,tool:'bili_ledger_mark',args:{bvid,status},check(){}})
  const sql=fn=>{
    const {DatabaseSync}=createRequire(import.meta.url)('node:sqlite')
    const db=new DatabaseSync(path)
    try{return fn(db)}finally{db.close()}
  }
  return {sql,state,path,mark,call:name=>client.call(name,{bvid})}
}
test('DSHM plugin-only transport preserves storage and matches platform dependencies',()=>{
  const env=dshmWorkerEnv('/signed/python',{HF_HOME:'moved'})
  assert.equal(env.HF_HOME,'moved')
  assert.equal(env.BILI_DSHM_INTERNAL_STDIO,'1')
  const packages=name=>readFileSync(new URL('../vendor/bilibili-mcp/'+name,import.meta.url),'utf8')
    .split(/\r?\n/).filter(s=>s&&!s.startsWith('#')&&!s.startsWith('mcp>'))
  assert.deepEqual(packages('requirements-dshm.txt'),packages('requirements.txt'))
})
test('status is observational, only a new autonomous selection creates an idempotent encounter',async t=>{
  const {call,state,path,mark,sql}=setup(t)
  const status=await call('bili_creator_relation_status')
  assert.equal(status.selectedToday,false)
  assert.equal(status.creatorUidStr,target)
  assert.equal(existsSync(path),false)
  assert.equal(state.charges,2)
  mark('主 Session 指定观看')
  await assert.rejects(call('bili_creator_encounter'),/入选/)
  mark()
  for(let i=0;i<2;i++){
    const r=await call('bili_creator_encounter')
    assert.equal(r.verifiedEncounters.videos,1)
    assert.equal(r.followOpportunity,false)
  }
  sql(db=>db.exec(`INSERT INTO creator_encounters VALUES('${uid}',${target},'BV1ab411c7mE',date('now','localtime','-1 day'));
    INSERT INTO creator_encounters VALUES('99',${target},'BV1ab411c7mF',date('now','localtime','-2 day'));
    CREATE TABLE actions(uid TEXT,bvid TEXT,kind TEXT,status TEXT,day TEXT);
    INSERT INTO actions VALUES('${uid}','${bvid}','collect','ok','2026-12-01')`))
  const row=await call('bili_creator_relation_status')
  assert.equal(row.verifiedEncounters.videos,2)
  assert.equal(row.verifiedEncounters.days,2)
  assert.equal(row.followOpportunity,true)
  assert.equal(row.videoActionHistory.collect,'confirmed-once')
  assert.equal(row.collectCurrent,'not-verified')
  state.relation=()=>{throw Error('offline')}
  assert.equal((await call('bili_creator_relation_status')).followCurrent,'unknown')
  await assert.rejects(call('bili_follow_creator'),/完整 Python/)
})
test('revocation and selection replaced during network read leave no new encounter',async t=>{
  const {call,state,mark,sql}=setup(t)
  mark()
  state.relation=()=>{state.agentFollowEnabled=false;return {attribute:2}}
  await assert.rejects(call('bili_creator_encounter'),/授权/)
  state.agentFollowEnabled=true
  state.relation=()=>{sql(db=>db.exec("UPDATE selected_videos SET account='99'"));return {attribute:2}}
  await assert.rejects(call('bili_creator_encounter'),/入选/)
  assert.equal(sql(db=>db.prepare("SELECT name FROM sqlite_master WHERE name='creator_encounters'").get()),undefined)
})
test('folder provenance requires account, id, title and visibility, with no delete operation',async t=>{
  const {call,state,sql}=setup(t)
  state.autoFavoriteDelete=false
  await assert.rejects(call('bili_fish_created_folders'),/授权/)
  assert.equal(state.calls,0)
  state.autoFavoriteDelete=true
  sql(db=>db.exec(`CREATE TABLE created_folders(uid TEXT,fid INTEGER,title TEXT,day TEXT,origin TEXT);
    INSERT INTO created_folders VALUES('${uid}',${target},'鱼','2026-12-01','autonomous'),('10',11,'他人','','')`))
  const item={mid:uid,id:target,attr:1,title:'鱼',media_count:4}
  for(const override of [{attr:0},{mid:'10'},{title:'改名'},{id:11},{}]){
    state.folders=()=>({list:[{...item,...override}]})
    const {folders}=await call('bili_fish_created_folders')
    if(Object.keys(override).length)assert.deepEqual(folders,[])
    else assert.equal(folders[0].fidStr,target)
  }
  await assert.rejects(call('bili_favorite_folder_delete'),/完整 Python/)
})

test('one-shot episode writer refuses basic mode, never replays a broken pipe',async()=>{
  const {EventEmitter}=await import('node:events')
  const {runInNewContext}=await import('node:vm')
  const code=readFileSync(new URL('../index.js',import.meta.url),'utf8')
  let launches=0,ready=false
  const sandbox={dshm:true,installing:false,venvReadyNow:()=>ready,assertSecureMcp:()=>true,venvPython:()=>'/signed/python',
    trustedLifeAccountTag:()=>uid,accountBinding:{generation:()=>1,status:()=>({activeUid:uid})},
    automaticSession:{current:()=>true},registeredLifeWrite:()=>({executorTool:'bili_video_like'}),
    lifeVideoActionBridge:{status:()=>({ready:true}),env:()=>({BILI_LIFE_ACTION_URL:'fixture',BILI_LIFE_ACTION_TOKEN:'fixture'})},
    cfg:{masterEnabled:true,autoVideoLike:true,autoVideoLikeDailyLimit:1},pluginDir:'plugin',stateDir:'home',join,Buffer,
    workerEnv:env=>dshmWorkerEnv('/signed/python',env),storagePyEnv:env=>env,setTimeout,clearTimeout,
    spawn(command,args,{env}){
      launches++
      assert.equal(command,'/signed/python')
      assert.equal(env.BILI_DSHM_INTERNAL_STDIO,'1')
      const child=new EventEmitter()
      child.stdout=new EventEmitter()
      child.stdin=new EventEmitter()
      child.stdin.end=()=>queueMicrotask(()=>child.stdin.emit('error',Error('EPIPE')))
      child.kill=()=>{}
      return child
    }}
  const write=runInNewContext(code.slice(code.indexOf('  const lifeWriteRuntimeReady='),code.indexOf('  const executeSharedDynamicWrite='))+
    code.slice(code.indexOf('  const lifeContinuationPythonWrite='),code.indexOf('  // Both an explicit Life watch choice'))+'\nlifeContinuationPythonWrite',sandbox)
  const run=()=>write({action:'like_video'},{accountUid:uid,scope:uid,accountGeneration:1,intentTicket:'a'.repeat(36)})
  assert.equal((await run()).attempted,false)
  assert.equal(launches,0)
  ready=true
  const result=await run()
  assert.equal(result.attempted,true)
  assert.equal(result.status,'unconfirmed')
  assert.equal(launches,1)
})
