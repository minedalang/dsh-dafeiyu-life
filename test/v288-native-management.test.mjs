import test from 'node:test'
import assert from 'node:assert/strict'
import {join,dirname} from 'node:path'
import {tmpdir} from 'node:os'
import {mkdirSync,mkdtempSync,readdirSync,readFileSync,writeFileSync,rmSync,renameSync,linkSync,symlinkSync,truncateSync} from 'node:fs'
import {createLifeSkillLearning} from '../lib/life-skill-learning.mjs'
import {createNativeStudyHost} from '../lib/study-native-host.mjs'
import {nativeSessionIds,createNativeWorkspace} from '../lib/study-native-workspace.mjs'
import {projectGrant} from '../lib/study-project.mjs'
import {hostDouble,nextServices} from './helpers/native-study-host-fixture.mjs'

const scope='c'.repeat(16),current=()=>true
function setup(t,{enabled=true,shell=false,diagnosticMs,managedPython}={}){
  const home=mkdtempSync(join(tmpdir(),'native-manage-')),stateDir=join(home,'state'),base=join(home,'授权目录')
  mkdirSync(stateDir);mkdirSync(base)
  for(const folder of ['学习','归档','其他'])mkdirSync(join(base,folder))
  writeFileSync(join(base,'归档','project-space.json'),'{}')
  writeFileSync(join(base,'私人文件'),'owner')
  const env={DAFEIYU_PROGRAM_SCOPE:scope,DAFEIYU_DSH_WORKSPACE:'',DAFEIYU_DSH_WORKSPACE_PARENT:base,DAFEIYU_PROGRAM_RUNNER:'linux',DAFEIYU_DSH_SHELL:shell?'verified-full':''}
  for(const [key,value] of Object.entries(env)){
    const old=process.env[key]
    process.env[key]=value
    t.after(()=>{if(old===undefined)delete process.env[key];else process.env[key]=old})
  }
  const {ctx,state}=hostDouble(base,{shell}),events=[]
  const host=createNativeStudyHost({ctx,stateDir,diagnosticMs,managedPython})
  const make=()=>createLifeSkillLearning({stateDir,nativeHost:host,onWorkspaceActivity:e=>events.push(e)})
  const book=make()
  if(enabled)assert.ok(book.manage(scope,{op:'studyPermission',key:'autonomy',enabled:true,revision:0},current).ok)
  const revision=()=>book.inspect(scope).revision
  const call=(action,args={},live=current)=>book.workspace(scope,{action,revision:revision(),...args},live)
  const status=async()=>(await call('status')).workspace
  const choose=async(path='学习')=>{
    const {token}=await status()
    const {folder}=await call('browse',{path,token})
    return {path,token,proof:folder.proof}
  }
  const grant=()=>projectGrant(scope,book.inspect(scope).study,stateDir)
  const files=enabled=>assert.equal(book.manage(scope,{op:'studyPermission',key:'nativeFiles',enabled,revision:revision()},current).ok,true)
  const init=async()=>{
    const r=await call('initialize',await choose())
    assert.equal(r.ok,true);return r.workspace
  }
  t.after(async()=>{await host.close();rmSync(home,{recursive:true,force:true})})
  return {home,stateDir,base,ctx,state,events,host,make,book,revision,call,status,choose,grant,files,init}
}
test('owner directory picker stays under the configured parent, rejects stale selection and cross-scope admission',async t=>{
  const w=setup(t)
  const {token}=await w.status()
  assert.equal(w.grant().runner,undefined)
  assert.equal((await w.call('browse',{token,path:'',revision:3})).ok,false)
  assert.equal((await w.call('browse',{token,path:''},()=>false)).ok,false)
  if(process.platform!=='win32')symlinkSync(w.home,join(w.base,'alias'),'dir')
  const {folder}=await w.call('browse',{token,path:''})
  assert.deepEqual(folder.children.sort(),['其他','学习'].sort())
  for(const path of ['/','a//b','../state','学习/..','C:/Windows','\\remote','alias','归档','.','私人文件']){
    assert.equal((await w.call('browse',{token,path})).ok,false,path)
  }
  const pick=await w.choose()
  renameSync(join(w.base,'学习'),join(w.base,'旧'))
  mkdirSync(join(w.base,'学习'))
  assert.equal((await w.call('initialize',pick)).ok,false)
  assert.equal((await w.call('initialize',{...pick,path:'其他'})).ok,false)
  assert.equal((await w.book.workspace('d'.repeat(16),{action:'initialize',revision:0,...pick},current)).ok,false)
  assert.deepEqual(readdirSync(join(w.base,'学习')),[])
})
test('managed init survives reopen, isolates offers, reports real usage and invalidates stale changes',async t=>{
  const w=setup(t)
  const pick=await w.choose()
  const {root,token}=await w.init()
  const id=(await w.status()).session
  assert.equal(w.grant().nativePath,root)
  assert.equal((await w.call('initialize',pick)).ok,false)
  assert.equal((await w.make().workspace(scope,{action:'status',revision:w.revision()},current)).workspace.root,root)
  const sid=[...nativeSessionIds(w.stateDir)][0]
  assert.equal(sid.slice(0,8),id)
  assert.ok(w.host.isDedicated(sid))
  w.state.cwd=root
  assert.equal((await w.call('probe',{token})).status,'ready')
  assert.equal((await w.call('status')).host.fileProbe,'verified')
  mkdirSync(join(root,'data'));writeFileSync(join(root,'data','a'),'你好')
  assert.deepEqual((await w.call('usage',{token})).usage,{files:1,bytes:6,partial:false,skipped:0})
  assert.ok(!JSON.stringify(w.book.inspect(scope)).includes(root))
  assert.ok(!JSON.stringify(w.events).includes(w.home))
  assert.ok(w.events.some(e=>e.action==='initialize'&&e.status==='saved'))
  assert.equal(readFileSync(join(w.base,'私人文件'),'utf8'),'owner')
})
test('owner diagnostic performs real file canaries on demand without a Life turn or new grant',async t=>{
  const w=setup(t),{root,token}=await w.init()
  w.state.cwd=root
  const revision=w.revision(),identity=w.grant().identity
  const {diagnostic:d}=await w.call('diagnostic',{token})
  assert.equal(d.passed,true)
  assert.equal(d.fileProbe,'verified')
  assert.deepEqual(d.toolChecks,{read:'ready',write:'ready',edit:'ready',bash:'disabled',pwsh:'disabled'})
  assert.equal(d.shellMode,'startup-not-authorized')
  assert.equal(d.ptc,'not-advertised')
  assert.ok(d.elapsedMs>=0)
  assert.equal(w.state.stats.calls,0)
  assert.ok(w.state.stats.probes>=4)
  assert.deepEqual(readdirSync(root).filter(n=>/^life-(probe|python)-/.test(n)),[])
  assert.equal(w.revision(),revision)
  assert.equal(w.grant().identity,identity)
  assert.ok(w.events.some(e=>e.action==='diagnostic'&&e.status==='started'))
  assert.deepEqual(w.events.at(-1).diagnostic,d)
  assert.ok(!JSON.stringify(d).includes(w.home))
  assert.ok(!JSON.stringify(w.book.inspect(scope)).includes('not-advertised'))
  w.state.badId=true
  const failed=(await w.call('diagnostic',{token})).diagnostic
  assert.equal(failed.passed,false)
  assert.equal(failed.toolChecks.read,'receipt-mismatch')
  assert.equal(failed.status,'no-native-tools')
  assert.equal(w.revision(),revision)
  assert.equal((await w.call('diagnostic',{token:'stale'})).status,'conflict')
  w.files(false)
  assert.equal((await w.call('diagnostic',{token})).status,'disabled')
})
test('learning diagnostic exercises the production offer, temporary journal and actual repair without real learning',async t=>{
  const w=setup(t),{root,token}=await w.init()
  w.state.cwd=root
  const before=w.book.inspect(scope)
  const d=(await w.call('diagnostic',{token,learning:true})).diagnostic
  assert.equal(d.learning.status,'verified',JSON.stringify(d.learning))
  assert.deepEqual(d.learning.steps.map(x=>x.stage),['topic','write','check-mismatch','edit','retry','reflect','journal-reopen','transfer-topic','transfer-write','transfer-check','feedback','withdraw','invalidate'])
  assert.ok(d.learning.steps.every(x=>x.status==='ready'))
  assert.equal(d.learning.cleanup,'removed')
  assert.equal(w.state.stats.calls,6)
  assert.equal(d.learning.journalCleanup,'removed')
  assert.equal(d.learning.journal,'temporary-disk')
  assert.equal(d.overall,'limited')
  assert.equal(w.events.at(-1).status,'learning-diagnostic-limited')
  assert.equal(d.shellPassed,null)
  assert.equal(d.activity.withReceipt,0)
  assert.equal(w.host.view(w.grant()).lastOutcome,undefined)
  assert.equal(w.revision(),before.revision)
  assert.deepEqual(w.book.inspect(scope).study.projects,before.study.projects)
  assert.deepEqual(readdirSync(root),[])
  assert.deepEqual(d.shellAdmission,{autonomy:true,owner:true,startupScope:'matched',startupFlag:'missing'})
  w.state.override=({out})=>out({isError:true,error:{info:{code:'FS_IO_ERROR'},message:'private '+w.home},content:[]})
  const fail=(await w.call('diagnostic',{token,learning:true})).diagnostic
  assert.equal(fail.hostPassed,true)
  assert.equal(fail.passed,false)
  assert.equal(fail.conclusion,'failed')
  assert.equal(w.events.at(-1).status,'learning-diagnostic-failed')
  assert.equal(fail.learning.status,'failed')
  assert.equal(fail.learning.stage,'write')
  assert.deepEqual(fail.learning.steps.at(-1),{stage:'write',status:'tool-error',issue:'FS_IO_ERROR'})
  assert.equal(fail.learning.cleanup,'removed')
  assert.ok(!JSON.stringify(fail).includes(w.home))
  assert.ok(!JSON.stringify(fail).includes('private'))
  assert.equal(w.revision(),before.revision)
  assert.deepEqual(readdirSync(root),[])
  w.state.override=undefined
  assert.ok(w.book.manage(scope,{op:'studyPermission',key:'processSelf',enabled:false,revision:w.revision()},current).ok)
  const calls=w.state.stats.calls
  const denied=(await w.call('diagnostic',{token,learning:true})).diagnostic
  assert.equal(denied.passed,false)
  assert.equal(denied.hostPassed,true)
  assert.equal(denied.conclusion,'partial')
  assert.equal(denied.learning.status,'not-authorized')
  assert.equal(denied.learning.stage,'self-processing')
  assert.equal(w.state.stats.calls,calls)
})
test('diagnostic never calls the host command provider or discloses its secrets',async t=>{
  const w=setup(t,{shell:true}),{root,token}=await w.init()
  w.state.cwd=root
  const revision=w.revision()
  w.state.override=({name,args,out})=>{
    assert.equal(name,'bash')
    const m=args.command.match(/printf %s '([^']+)' > '([^']+)'/)
    assert.ok(m);writeFileSync(m[2],m[1])
    return out({isError:false,value:{kind:'foreground',cwd:root,exitCode:0,sandbox:{mode:'workspace-write',enforcement:'full'}},content:[]})
  }
  const good=(await w.call('diagnostic',{token})).diagnostic
  assert.equal(good.passed,true)
  assert.deepEqual(good.shellEvidence.shell,{status:'ready',kind:'memory',hostShell:false})
  assert.equal(good.toolChecks.bash,'host-blocked')
  w.state.override=()=>{throw Error('secret '+w.home)}
  const d=(await w.call('diagnostic',{token})).diagnostic
  assert.equal(d.shellPassed,true)
  assert.equal(d.shell,'virtual-ready')
  assert.equal(d.fileProbe,'verified')
  assert.equal(w.state.stats.calls,0)
  assert.ok(!JSON.stringify(w.events).includes('secret'))
  assert.ok(!JSON.stringify(w.events).includes(w.home))
  assert.ok(!w.host.view(w.grant()).tools.includes('bash'))
  assert.equal(w.revision(),revision)
  assert.ok(w.book.manage(scope,{op:'studyPermission',key:'nativeShell',enabled:false,revision},current).ok)
  const previous=w.state.stats.calls
  const paused=(await w.call('diagnostic',{token})).diagnostic
  assert.equal(paused.shellMode,'owner-paused')
  assert.equal(paused.shellEvidence,undefined)
  assert.equal(w.state.stats.calls,previous)
})
test('second diagnostic while the host is busy cannot reuse a previous successful receipt',async t=>{
  const w=setup(t),{root,token}=await w.init()
  w.state.cwd=root
  assert.ok((await w.call('diagnostic',{token})).diagnostic.passed)
  let release,started
  const entered=new Promise(r=>started=r)
  w.state.before=()=>{started();return new Promise(r=>release=r)}
  const first=w.call('diagnostic',{token})
  await entered
  const busy=(await w.call('diagnostic',{token})).diagnostic
  assert.equal(busy.status,'busy')
  assert.equal(busy.passed,false)
  assert.equal(busy.toolChecks,undefined)
  assert.equal(busy.shellEvidence,undefined)
  w.state.before=undefined;release()
  assert.ok((await first).diagnostic.passed)
})
test('copy verifies binary bytes, previous directories and sessions survive switching and explicit rollback',async t=>{
  const w=setup(t)
  const {root}=await w.init()
  w.state.cwd=root
  const original=w.grant()
  await w.host.open(original,current)
  const ticket=w.host.capture(original)
  const raw=Buffer.from([255,0,7,12])
  mkdirSync(join(root,'data'));writeFileSync(join(root,'data','bin'),raw)
  const pick=await w.choose('其他')
  assert.equal((await w.call('migrate',pick)).status,'pause')
  w.files(false)
  assert.equal((await w.call('probe',{token:pick.token})).ok,false)
  const moved=await w.call('migrate',pick)
  assert.ok(moved.ok)
  const destination=moved.workspace.root
  assert.notEqual(destination,root)
  for(const r of [root,destination])assert.deepEqual(readFileSync(join(r,'data','bin')),raw)
  assert.equal((await w.call('switch',pick)).ok,false)
  assert.equal(w.grant().nativePath,undefined)
  const old=moved.workspace.history[0]
  const {token}=moved.workspace
  assert.equal((await w.call('restore',{token,id:'bogus'})).ok,false)
  assert.equal((await w.call('restore',{token,id:old.id})).workspace.root,root)
  w.files(true)
  assert.notEqual(original.identity,w.grant().identity)
  assert.equal(w.host.view(original).status,'workspace-unavailable')
  await assert.rejects(w.host.call(w.grant(),'read',{file_path:'a'},current,()=>true,ticket))
  assert.equal((await w.host.open(w.grant(),current)).status,'ready')
  assert.equal(w.state.stats.resumed,1)
  w.files(false)
  const blank=await w.call('switch',await w.choose(''))
  assert.deepEqual(readdirSync(blank.workspace.root),[])
  const host=createNativeStudyHost({ctx:{},stateDir:w.stateDir})
  for(const row of blank.workspace.history)assert.ok(host.isDedicated(row.id))
  await host.close()
})
test('offline, path replacement, damaged marker and missing identity fail closed without Python fallback',async t=>{
  const w=setup(t)
  const {root}=await w.init()
  renameSync(root,root+'-removed')
  for(const replaced of [false,true]){
    if(replaced)mkdirSync(root)
    assert.equal((await w.status()).status,'unavailable')
    assert.equal(w.grant().nativePath,undefined)
    assert.equal(w.grant().runner,undefined)
  }
  rmSync(root,{recursive:true})
  renameSync(root+'-removed',root)
  assert.equal((await w.status()).status,'verified')
  const file=join(w.stateDir,'native-workspace-'+scope+'.json')
  writeFileSync(file,'bad')
  assert.equal((await w.status()).status,'unavailable')
  assert.equal(w.grant().runner,undefined)
  assert.equal((await w.call('initialize',{})).ok,false)
  assert.equal(readFileSync(file,'utf8'),'bad')
})
test('migration refuses external links, special entries and excessive copies, leaves source authoritative',async t=>{
  const w=setup(t)
  const {root,token}=await w.init()
  w.files(false)
  const pick=await w.choose('其他')
  linkSync(join(w.base,'私人文件'),join(root,'hard'))
  if(process.platform!=='win32')symlinkSync(w.stateDir,join(root,'alias'),'dir')
  const usage=(await w.call('usage',{token})).usage
  assert.equal(usage.files,0);assert.ok(usage.skipped>=1)
  assert.equal((await w.call('migrate',pick)).status,'copy')
  for(const item of readdirSync(root))rmSync(join(root,item))
  writeFileSync(join(root,'big'),'')
  truncateSync(join(root,'big'),32*1024*1024+1)
  assert.equal((await w.call('migrate',pick)).status,'copy')
  assert.equal((await w.status()).root,root)
  assert.deepEqual(readdirSync(join(w.base,'其他')),[])
  assert.equal(readFileSync(join(w.base,'私人文件'),'utf8'),'owner')
})
test('fixed CLI binding remains pinned until startup selects managed mode explicitly',async t=>{
  const w=setup(t)
  const {root}=createNativeWorkspace(w.stateDir,scope,w.base)
  process.env.DAFEIYU_DSH_WORKSPACE=root
  const {mode,token}=await w.status()
  assert.equal(mode,'fixed')
  assert.equal((await w.call('browse',{token,path:''})).ok,false)
  assert.equal((await w.call('switch',{token})).status,'locked')
  delete process.env.DAFEIYU_DSH_WORKSPACE
  w.files(false)
  assert.equal((await w.call('switch',await w.choose())).workspace.history[0].root,root)
})

test('production route requires loopback intent, current account epoch and binding proof',async t=>{
  const {explicitManagementIntent}=await import('../lib/management-host-auth.mjs')
  const vm=await import('node:vm')
  const w=setup(t)
  const source=readFileSync(new URL('../index.js',import.meta.url),'utf8')
  const start=source.indexOf("    if(path==='/api/bili-duty/local-skill-learning')"),end=source.indexOf('    const localThoughtAccess=',start)
  let generation=1
  const handler=vm.runInNewContext('(async(path,req,res)=>{'+source.slice(start,end)+'})',{
    explicitManagementIntent,localSkillLearning:w.book,url:new URL('http://localhost/'),refreshCfg(){},
    localOwnerThoughtReadScope:()=>scope,integrationAvailable:current,accountBinding:{generation:()=>generation},
    localOwnerThoughtReadiness:()=>({localLifePlansRevision:'demo'}),readBody:req=>req.body(),sendJson:(_,status,body,headers)=>({status,body,headers})})
  const api=(fields,extra={})=>handler('/api/bili-duty/local-skill-learning',{method:'POST',body:()=>({op:'nativeWorkspace',revision:w.revision(),localLifePlansRevision:'demo',...fields}),
    headers:{host:'localhost','x-dafeiyu-management-intent':'1'},socket:{remoteAddress:'127.0.0.1'},...extra})
  const view=await api({action:'status'})
  assert.equal(view.status,200)
  for(const peer of ['0:0:0:0:0:0:0:1','::ffff:7f00:1','::ffff:127.0.0.1'])
    assert.equal((await api({action:'status'},{socket:{remoteAddress:peer}})).status,200)
  assert.equal((await api({action:'status'},{socket:{remoteAddress:'::ffff:7f00:2'}})).status,403)
  assert.equal(view.headers['cache-control'],'no-store')
  const payload={action:'initialize',...await w.choose()}
  assert.equal((await api(payload,{headers:{host:'localhost'}})).status,403)
  assert.equal((await api(payload,{socket:{remoteAddress:'10.0.0.1'}})).status,403)
  assert.equal((await api(payload,{body:()=>{generation++;return payload}})).status,409)
  assert.equal((await api({...payload,localLifePlansRevision:'expired'})).status,409)
  assert.equal((await api({...payload,proof:'bad'})).status,409)
  assert.equal((await api(payload)).status,200)
  assert.equal((await api(payload)).status,409)
  const token=(await w.status()).token
  w.ctx.get=name=>name==='workingDirectory'?{get:w.ctx.workingDirectory.get}:w.ctx[name]
  const issues=[{service:'workingDirectory',method:'host',issue:'method-unavailable'}]
  const missing=await api({action:'status',revision:w.revision()})
  assert.equal(missing.body.workspace.status,'verified')
  assert.deepEqual(missing.body.host.hostIssues,issues)
  assert.deepEqual(missing.body.compatibility,{family:'incomplete',issues})
  const probe={action:'probe',token,revision:w.revision()}
  assert.equal((await api(probe,{socket:{remoteAddress:'10.0.0.1'}})).status,403)
  const failed=await api(probe)
  assert.equal(failed.status,200)
  assert.equal(failed.body.status,'host-unavailable')
  assert.deepEqual(failed.body.hostIssues,issues)
  const diagnostic={...probe,action:'diagnostic'}
  assert.equal((await api(diagnostic,{socket:{remoteAddress:'10.0.0.1'}})).status,403)
  assert.equal((await api({...diagnostic,token:'wrong'})).status,409)
  const d=await api(diagnostic)
  assert.equal(d.status,200)
  assert.equal(d.body.diagnostic.status,'host-unavailable')
  assert.deepEqual(d.body.diagnostic.hostIssues,issues)
  assert.equal(d.body.diagnostic.passed,false)
  assert.equal(w.state.stats.created,0)
})

function noStartupOptions(){
  for(const key of ['DAFEIYU_PROGRAM_SCOPE','DAFEIYU_DSH_WORKSPACE','DAFEIYU_DSH_WORKSPACE_PARENT','DAFEIYU_PROGRAM_RUNNER'])delete process.env[key]
}
test('fresh owner initializes the recommended folder from UI without environment variables or a restart',async t=>{
  const w=setup(t);noStartupOptions()
  const fresh=await w.status()
  assert.equal(fresh.mode,'new')
  assert.equal(fresh.status,'empty')
  assert.equal(w.grant(),undefined)
  const parent=fresh.suggestedParent
  const {folder}=await w.call('browse',{token:fresh.token,parent,path:''})
  assert.equal(folder.exists,false)
  assert.ok(folder.readable&&folder.writable)
  assert.equal((await w.call('browse',{token:fresh.token,parent:w.stateDir,path:''})).ok,false)
  assert.equal((await w.call('browse',{token:fresh.token,parent:w.home,path:''})).ok,false)
  assert.equal((await w.call('browse',{token:fresh.token,parent:'relative',path:''})).ok,false)
  const pick={token:fresh.token,parent,path:'',proof:folder.proof}
  const init=await w.call('initialize',pick)
  assert.ok(init.ok)
  const {root,token}=init.workspace
  assert.equal(init.workspace.mode,'ui')
  assert.ok(root.startsWith(parent))
  assert.equal(w.grant().nativePath,root)
  assert.equal(w.grant().shell,false)
  assert.equal(projectGrant('a'.repeat(16),{},w.stateDir),undefined)
  assert.equal((await w.book.workspace('a'.repeat(16),{action:'initialize',revision:0,...pick},current)).ok,false)
  const second=w.make()
  const status=(await second.workspace(scope,{action:'status',revision:w.revision()},current)).workspace
  assert.equal(status.root,root)
  const reopened=projectGrant(scope,second.inspect(scope).study,w.stateDir)
  assert.equal(reopened.identity,w.grant().identity)
  w.state.cwd=root
  assert.equal((await w.call('probe',{token})).status,'ready')
  assert.equal(w.host.view(reopened).fileProbe,'verified')
  w.files(false)
  assert.equal(w.grant().nativePath,undefined)
  assert.equal(w.grant().runner,undefined)
  w.files(true)
  renameSync(root,root+'-offline')
  assert.equal((await w.status()).status,'unavailable')
  assert.equal(w.grant().nativePath,undefined)
  assert.equal(w.grant().runner,undefined)
  mkdirSync(root)
  assert.equal((await w.status()).status,'unavailable')
  rmSync(root,{recursive:true})
  renameSync(root+'-offline',root)
  assert.equal((await w.status()).status,'verified')
})

test('absolute parent preview binds target and scope; new parent is created only on confirmed valid CAS',async t=>{
  const w=setup(t);noStartupOptions()
  const {token}=await w.status()
  const parent=join(w.home,'新位置')
  const {folder}=await w.call('browse',{token,parent,path:''})
  assert.equal(folder.exists,false)
  assert.equal((await w.call('initialize',{token,parent:join(w.home,'不同位置'),path:'',proof:folder.proof})).ok,false)
  assert.equal((await w.call('initialize',{token,parent,path:'',proof:folder.proof},()=>false)).ok,false)
  assert.ok(!readdirSync(w.home).includes('新位置'))
  mkdirSync(parent)
  assert.equal((await w.call('initialize',{token,parent,path:'',proof:folder.proof})).ok,false)
  assert.deepEqual(readdirSync(parent),[])
  if(process.platform!=='win32'){
    const alias=join(w.home,'alias')
    symlinkSync(parent,alias,'dir')
    assert.equal((await w.call('browse',{token,parent:alias,path:''})).ok,false)
  }
  const verified=(await w.call('browse',{token,parent,path:''})).folder
  const initialized=await w.call('initialize',{token,parent,path:'',proof:verified.proof})
  assert.ok(initialized.ok)
  const root=initialized.workspace.root
  writeFileSync(join(root,'notes.txt'),'original')
  w.files(false)
  const dest=join(w.home,'迁移位置')
  const next=(await w.call('browse',{token:initialized.workspace.token,parent:dest,path:''})).folder
  const moved=await w.call('migrate',{token:initialized.workspace.token,parent:dest,path:'',proof:next.proof})
  assert.ok(moved.ok)
  assert.equal(readFileSync(join(moved.workspace.root,'notes.txt'),'utf8'),'original')
  assert.equal(readFileSync(join(root,'notes.txt'),'utf8'),'original')
  assert.equal((await w.call('restore',{token:moved.workspace.token,id:moved.workspace.history[0].id})).workspace.root,root)
})

test('UI explicitly takes over an existing fixed CLI binding without changing files, session or environment',async t=>{
  const w=setup(t)
  const {root,sessionId}=createNativeWorkspace(w.stateDir,scope,w.base)
  process.env.DAFEIYU_DSH_WORKSPACE=root
  writeFileSync(join(root,'old.txt'),'old')
  const {token}=await w.status()
  assert.equal((await w.call('adopt',{token})).status,'pause')
  const stale=w.grant()
  w.files(false)
  assert.equal((await w.call('adopt',{token})).workspace.mode,'ui')
  assert.equal(process.env.DAFEIYU_DSH_WORKSPACE,root)
  noStartupOptions()
  w.files(true)
  assert.equal(w.grant().nativePath,root)
  assert.equal(w.host.view(stale).status,'workspace-unavailable')
  assert.ok(w.host.isDedicated(sessionId))
  assert.equal(readFileSync(join(root,'old.txt'),'utf8'),'old')
  assert.equal((await w.status()).history.length,0)
})

test('an inactive old binding can be intentionally adopted without startup flags, never implicitly activated',async t=>{
  const w=setup(t)
  const {root}=createNativeWorkspace(w.stateDir,scope,w.base)
  noStartupOptions()
  const old=await w.status()
  assert.equal(old.mode,'legacy')
  assert.equal(w.grant(),undefined)
  assert.equal((await w.call('probe',{token:old.token})).ok,false)
  w.files(false)
  assert.ok((await w.call('adopt',{token:old.token})).ok)
  assert.equal((await w.status()).root,root)
  w.files(true)
  assert.equal(w.grant().nativePath,root)
})

test('workspace cancel endpoint is idempotent and reports a drained native host',async t=>{
  const w=setup(t)
  await w.init()
  const {token}=await w.status()
  const result=await w.call('cancel',{token})
  assert.equal(result.ok,true)
  assert.equal(result.status,'cancelled')
  assert.equal(result.drained,true)
  assert.equal(result.host.status,'not-open')
  const again=await w.call('cancel',{token:(await w.status()).token})
  assert.equal(again.ok,true)
  assert.equal(again.status,'cancelled')
  assert.equal(again.drained,true)
})

test('owner probe identifies absent services, missing methods and failed lookups without leaking or dispatching',async t=>{
  const w=setup(t),{root,token}=await w.init()
  w.state.cwd=root
  const unavailable=new Set(['sessionPersistence'])
  const throwing=new Set(['sandboxPolicy'])
  const wd={get:w.ctx.workingDirectory.get}
  // Cordis get() only yields live providers. The old property proxy still
  // appears present here; it must never admit an unavailable service.
  w.ctx.get=name=>{
    if(throwing.has(name))throw Error('private host detail '+w.home)
    if(unavailable.has(name))return undefined
    if(name==='workingDirectory')return wd
    return w.ctx[name]
  }
  const expected=[
    {service:'sessionPersistence',issue:'service-unavailable'},
    {service:'workingDirectory',method:'host',issue:'method-unavailable'},
    {service:'sandboxPolicy',issue:'lookup-error'}
  ]
  const initial=await w.call('status')
  assert.equal(initial.workspace.status,'verified')
  assert.equal(initial.host.status,'host-unavailable')
  assert.deepEqual(initial.host.hostIssues,expected)
  const probe=await w.call('probe',{token})
  assert.equal(probe.status,'host-unavailable')
  assert.deepEqual(probe.hostIssues,expected)
  assert.deepEqual(probe.host.hostIssues,expected)
  assert.deepEqual(w.events.at(-1),{action:'probe',status:'host-unavailable',hostIssues:expected})
  assert.ok(!JSON.stringify(probe).includes(w.home))
  assert.ok(!JSON.stringify(w.events).includes('private host detail'))
  assert.equal(w.state.stats.created,0)
  assert.equal(w.state.stats.probes,0)
  assert.deepEqual(readdirSync(root),[])
  assert.equal(w.book.inspect(scope).study.nativeHost.hostIssues,undefined)
  assert.equal((await w.call('probe',{token:'stale'})).status,'conflict')
  unavailable.clear();throwing.clear();wd.host=w.ctx.workingDirectory.host
  assert.equal((await w.call('status')).host.status,'not-open')
  const ready=await w.call('probe',{token})
  assert.equal(ready.status,'ready')
  assert.deepEqual(ready.host.tools,['read','write','edit'])
  assert.equal(ready.hostIssues,undefined)
  assert.equal(w.state.stats.created,1)
  assert.equal((await w.status()).root,root)
})

test('explicit reprobe reruns canaries and withdraws cached successes on the same Session',async t=>{
  const w=setup(t),{root,token}=await w.init()
  w.state.cwd=root
  assert.equal((await w.call('probe',{token})).status,'ready')
  assert.equal(w.state.stats.probes,4)
  w.state.skipGuard=true
  assert.equal((await w.call('probe',{token})).status,'no-native-tools')
  assert.deepEqual(w.host.view(w.grant()).tools,[])
  w.state.skipGuard=false
  assert.equal((await w.call('probe',{token})).status,'ready')
  assert.equal(w.state.stats.created,1)
  assert.equal(w.state.stats.probes,12)
  assert.deepEqual(readdirSync(root),[])
  assert.deepEqual(w.events.at(-1),{action:'probe',status:'ready',protocol:'direct',tools:['read','write','edit'],toolChecks:{read:'ready',write:'ready',edit:'ready',bash:'disabled',pwsh:'disabled'}})
})

test('new autonomy is opt-in; initialization, tool probes and model offers stay off until confirmed',async t=>{
  const w=setup(t,{enabled:false})
  assert.equal(w.book.inspect(scope).study.enabled,false)
  assert.ok(w.book.inspect(scope).works.every(x=>!x.enabled))
  assert.equal(w.book.offer(scope),null)
  assert.equal(w.book.offerStudyStart(scope),null)
  const pick=await w.choose()
  assert.equal((await w.call('initialize',pick)).status,'disabled')
  assert.equal(w.state.stats.created,0)
  assert.equal((await w.status()).status,'empty')
  assert.ok(w.book.manage(scope,{op:'studyPermission',key:'autonomy',enabled:true,revision:w.revision()},current).ok)
  assert.equal(w.make().inspect(scope).study.enabled,true)
  assert.ok(w.make().inspect(scope).works.every(x=>x.enabled))
  const {root,token}=await w.init()
  assert.equal(w.state.stats.created,0)
  w.state.cwd=root
  assert.equal((await w.call('probe',{token})).status,'ready')
  assert.ok(w.book.manage(scope,{op:'studyPermission',key:'autonomy',enabled:false,revision:w.revision()},current).ok)
  assert.equal(w.make().offer(scope),null)
  assert.equal((await w.call('probe',{token})).status,'disabled')
  assert.equal((await w.status()).root,root)
})

test('guided owner setup verifies the full file cycle before activating any learning grant',async t=>{
  const w=setup(t,{enabled:false}),setupArgs={setup:true,previewOnly:false,mode:'isolated'}
  const pick=await w.choose()
  assert.equal((await w.call('initialize',{...pick,setup:true,previewOnly:true})).status,'disabled')
  const {workspace:{root,token}}=await w.call('initialize',{...pick,...setupArgs})
  const args={...setupArgs,token}
  w.state.cwd=root
  assert.equal((await w.call('activate',args)).status,'unverified')
  assert.equal((await w.call('probe',{token})).status,'disabled')
  const all=w.state.defs
  w.state.defs=all.filter(x=>x.name==='read')
  assert.deepEqual((await w.call('probe',args)).host.tools,['read'])
  assert.equal((await w.call('status')).workspaceReady,false)
  assert.equal((await w.call('activate',args)).status,'unverified')
  assert.equal(w.book.offerStudyStart(scope),null)
  w.state.defs=all
  assert.equal((await w.call('probe',args)).host.fileProbe,'verified')
  assert.equal((await w.call('status')).workspaceReady,true)
  assert.equal(w.make().inspect(scope).study.enabled,false)
  assert.ok(w.book.inspect(scope).works.every(x=>!x.enabled))
  assert.equal((await w.call('activate',{...args,token:'stale'})).status,'conflict')
  assert.equal((await w.call('activate',args,()=>false)).status,'conflict')
  w.state.mode='read-only'
  assert.equal((await w.call('activate',args)).status,'unverified')
  w.state.mode='workspace-write'
  assert.equal((await w.call('activate',args)).status,'activated')
  assert.ok(w.make().inspect(scope).study.enabled)
  assert.ok(w.book.inspect(scope).works.every(x=>x.enabled))
  assert.deepEqual(readdirSync(root),[])
})

test('setup failures retain the binding, expose only the failed stage and allow retry',async t=>{
  const w=setup(t,{enabled:false}),setupArgs={setup:true,previewOnly:false,mode:'isolated'}
  const {workspace:{root,token}}=await w.call('initialize',{...await w.choose(),...setupArgs})
  w.state.cwd=root
  const create=w.ctx.agents.create
  w.ctx.agents.create=async()=>{throw Error('private '+root)}
  const first=await w.call('probe',{...setupArgs,token})
  assert.equal(first.stage,'create')
  assert.equal(first.host.stage,'create')
  assert.deepEqual(w.events.at(-1),{action:'probe',status:'host-error',stage:'create'})
  assert.ok(!JSON.stringify(first).includes(root))
  assert.equal(w.book.offerStudyStart(scope),null)
  w.ctx.agents.create=create
  assert.equal((await w.call('probe',{...setupArgs,token})).status,'ready')
  assert.equal((await w.status()).root,root)
  w.files(false)
  assert.equal((await w.call('activate',{...setupArgs,token})).status,'unverified')
  assert.equal(w.make().inspect(scope).study.enabled,false)
})

test('offline active binding can explicitly restore a verified retired directory, never adopt its replacement',async t=>{
  const w=setup(t)
  const {root}=await w.init()
  writeFileSync(join(root,'keep.txt'),'prior')
  w.files(false)
  const initial=await w.status()
  const {folder}=await w.call('browse',{token:initial.token,parent:join(w.base,'其他'),path:''})
  const moved=await w.call('switch',{token:initial.token,parent:folder.parent,path:'',proof:folder.proof})
  assert.equal(moved.ok,true)
  const active=moved.workspace.root
  renameSync(active,active+'-offline');mkdirSync(active)
  writeFileSync(join(active,'different.txt'),'not our original directory')
  const offline=await w.status()
  assert.equal(offline.status,'unavailable')
  assert.equal(offline.registeredRoot,active)
  assert.equal(offline.root,undefined)
  assert.ok(offline.token)
  assert.equal(w.grant().runner,undefined)
  assert.equal((await w.call('restore',{token:initial.token,id:offline.history[0].id})).status,'conflict')
  w.files(true)
  assert.equal((await w.call('restore',{token:offline.token,id:offline.history[0].id})).status,'pause')
  w.files(false)
  const restored=await w.call('restore',{token:offline.token,id:offline.history[0].id})
  assert.equal(restored.workspace.root,root)
  assert.equal(readFileSync(join(root,'keep.txt'),'utf8'),'prior')
  assert.equal(readFileSync(join(active,'different.txt'),'utf8'),'not our original directory')
  assert.ok(restored.workspace.history.some(r=>r.root===active))
  assert.equal(w.grant().nativePath,undefined)
})

test('a second process cannot migrate, probe or report cancellation drained under a live workspace operation',{timeout:15000},async t=>{
  const {spawn}=await import('node:child_process')
  const {once}=await import('node:events')
  const w=setup(t),initial=await w.init()
  const moduleURL=new URL('../lib/study-native-workspace.mjs',import.meta.url).href
  const child=spawn(process.execPath,['--input-type=module','-e',`
    import {withNativeOperation} from ${JSON.stringify(moduleURL)}
    await withNativeOperation(process.argv[1],process.argv[2],async()=>{
      console.log('held')
      await new Promise(resolve=>process.stdin.once('end',resolve).resume())
    })
  `,w.stateDir,scope],{stdio:['pipe','pipe','inherit']})
  t.after(()=>{if(child.exitCode===null)child.kill()})
  const exit=once(child,'exit')
  assert.equal(String((await once(child.stdout,'data'))[0]).trim(),'held')
  const token=initial.token
  assert.equal((await w.call('probe',{token})).status,'busy')
  const cancel=await w.call('cancel',{token})
  assert.equal(cancel.drained,false)
  assert.equal(cancel.status,'busy')
  w.files(false)
  const target=await w.choose('其他')
  assert.equal((await w.call('migrate',target)).status,'busy')
  assert.equal((await w.status()).token,token)
  child.stdin.end()
  assert.equal((await exit)[0],0)
  assert.equal((await w.call('migrate',target)).status,'saved')
})

test('missing startup scope and flag allow passive preflight but never dispatch a process or disclose identity',async t=>{
  const w=setup(t,{shell:true})
  noStartupOptions();delete process.env.DAFEIYU_DSH_SHELL
  const fresh=await w.status()
  const pick={token:fresh.token,parent:fresh.suggestedParent,path:''}
  const {folder}=await w.call('browse',pick)
  const {workspace:{token,root}}=await w.call('initialize',{...pick,proof:folder.proof})
  w.state.cwd=root
  w.ctx.sandbox.describe=async signal=>{
    assert.ok(!signal.aborted)
    return {runner:'windows-acl',enforcement:'partial',path:w.home,secret:scope}
  }
  w.ctx.ptcRuntime={}
  const d=(await w.call('diagnostic',{token,learning:true})).diagnostic
  assert.deepEqual(d.shellAdmission,{autonomy:true,owner:true,source:'files',startupScope:'missing',startupFlag:'missing'})
  assert.equal(d.shellPassed,null)
  assert.equal(d.overall,'limited')
  assert.equal(d.learning.status,'verified')
  assert.deepEqual(d.process,{registry:{bash:'advertised',pwsh:'not-registered'},shellService:true,confinement:true,
    description:'reported',runner:'windows-acl',enforcement:'partial',ptcRuntime:true,ptcRoot:'absent'})
  assert.equal(w.grant().shell,false)
  assert.equal(w.state.stats.calls,6)
  assert.ok(!JSON.stringify(w.events).includes(scope)&&!JSON.stringify(w.events).includes(w.home))
  assert.ok(!process.env.DAFEIYU_PROGRAM_SCOPE&&!process.env.DAFEIYU_DSH_SHELL)
  w.ctx.sandbox.describe=async()=>({runner:w.home,enforcement:scope})
  const unknown=(await w.call('diagnostic',{token})).diagnostic
  assert.equal(unknown.process.runner,undefined)
  assert.equal(unknown.process.enforcement,undefined)
  w.ctx.sandbox.describe=async()=>{throw Error(w.home)}
  const error=(await w.call('diagnostic',{token})).diagnostic
  assert.equal(error.process.description,'error')
  assert.ok(!JSON.stringify(w.events).includes(scope)&&!JSON.stringify(w.events).includes(w.home))
  w.ctx.sandbox.describe=()=>new Promise(()=>{})
  const timeout=(await w.call('diagnostic',{token})).diagnostic
  assert.equal(timeout.process.description,'timeout')
  assert.equal(timeout.filePassed,true)
  assert.equal(timeout.process.enforcement,undefined)
  assert.equal(w.state.stats.calls,6)
})

test('new sample failure and an unrecognized file are never reported as a fully successful exercise',async t=>{
  const w=setup(t),{token,root}=await w.init()
  w.state.cwd=root
  const revision=w.revision()
  w.state.before=(name,args)=>{
    if(name==='write'&&args.file_path.endsWith('transfer.txt'))
      w.state.override=({out})=>out({isError:true,error:{code:'generic',info:{code:'FS_ACCESS_DENIED'}},content:[]})
  }
  const d=(await w.call('diagnostic',{token,learning:true})).diagnostic
  assert.equal(d.learning.stage,'transfer-write')
  assert.equal(d.learning.steps.at(-1).issue,'FS_ACCESS_DENIED')
  assert.equal(d.learning.journalCleanup,'removed')
  assert.equal(d.learning.cleanup,'removed')
  assert.equal(d.passed,false)
  assert.deepEqual(readdirSync(root),[])
  delete w.state.override
  let foreign
  w.state.before=(name,args)=>{
    if(name==='write'&&args.file_path.endsWith('transfer.txt')){
      foreign=join(root,args.file_path,'..','unknown.txt')
      writeFileSync(foreign,'private')
    }
  }
  const second=(await w.call('diagnostic',{token,learning:true})).diagnostic
  assert.equal(second.learning.stage,'cleanup')
  assert.equal(second.learning.cleanup,'retained')
  assert.equal(second.learning.journalCleanup,'removed')
  assert.equal(second.overall,'failed')
  assert.equal(readFileSync(foreign,'utf8'),'private')
  assert.equal(w.revision(),revision)
  assert.ok(!JSON.stringify(w.events).includes('unknown.txt'))
})

test('damaged temporary journal stops before publishing a second step and preserves changed bytes',async t=>{
  const w=setup(t),{token,root}=await w.init()
  w.state.cwd=root
  const revision=w.revision()
  let damaged
  w.state.before=(name,args)=>{
    if(name==='write'&&args.file_path.endsWith('sample.txt')){
      const dir=readdirSync(w.stateDir).find(f=>f.startsWith('life-check-'))
      damaged=join(w.stateDir,dir,'local-workbench',scope,'index.json')
      writeFileSync(damaged,'{}')
    }
  }
  const d=(await w.call('diagnostic',{token,learning:true})).diagnostic
  assert.equal(d.learning.status,'failed')
  assert.equal(d.learning.stage,'write-commit')
  assert.equal(d.learning.journalCleanup,'retained')
  assert.equal(d.learning.cleanup,'removed')
  assert.equal(readFileSync(damaged,'utf8'),'{}')
  assert.equal(w.revision(),revision)
  assert.deepEqual(readdirSync(root),[])
})

test('decision sample rejects menu-only expansion, private details and duplicated or out-of-window events',async()=>{
  const {nativeTrace}=await import('../lib/study-native-diagnostic.mjs')
  const event=(kind,code)=>({type:'context-evidence',kind,code})
  const hit=event('study-selection','native-not-saved')
  const rows=[{steps:[event('study-window','life-menu'),hit,hit,event('study-composition','native-private')],detailMayBeIncomplete:true},
    ...Array.from({length:59},()=>({steps:[]})),{steps:[event('study-composition','native-received')]}]
  assert.deepEqual(nativeTrace(rows),{status:'sample',runs:60,incomplete:1,windows:0,offered:0,ready:0,pending:0,
    selected:1,unsaved:1,opened:0,received:0,errors:0,checks:0})
})

async function selectDirectory(w){
  noStartupOptions()
  delete process.env.DAFEIYU_DSH_SHELL
  const {suggestedParent:parent,token}=await w.status()
  const pick={parent,token,path:''}
  const {folder}=await w.call('browse',pick)
  const {workspace}=await w.call('initialize',{...pick,proof:folder.proof,setup:true,previewOnly:false})
  w.state.cwd=workspace.root
  return {token:workspace.token,setup:true,previewOnly:false,mode:'isolated'}
}
function commandProvider(w,tool='bash'){
  const def=w.state.defs.find(d=>d.name==='bash')
  def.name=tool
  const commands=[]
  w.state.override=({name,args,out})=>{
    if(name!==tool)throw Error('unexpected tool')
    commands.push(args.command)
    const match=tool==='bash'?args.command.match(/printf %s '([^']+)' > '([^']+)'/):
      args.command.match(/WriteAllText\('([^']+)','([^']+)'\)/)
    if(match)writeFileSync(match[tool==='bash'?2:1],match[tool==='bash'?1:2])
    return out({isError:false,value:{kind:'foreground',cwd:w.state.cwd,exitCode:0,
      sandbox:{mode:'workspace-write',enforcement:'full'}},content:[{type:'text',text:'ok'}]})
  }
  return commands
}
for(const tool of ['bash','pwsh'])test('one directory choice restores isolated shell with '+tool+' present without startup variables',async t=>{
  const w=setup(t,{enabled:false,shell:true}),args=await selectDirectory(w)
  const cmds=commandProvider(w,tool)
  assert.equal((await w.call('start',{...args,previewOnly:true})).ok,false)
  assert.equal((await w.call('start',{...args,token:'old'})).ok,false)
  assert.equal(cmds.length,0)
  assert.equal((await w.call('start',args)).status,'activated')
  assert.equal(cmds.length,0)
  const first=w.book.inspect(scope).study
  assert.equal(first.nativeHost.shell,'virtual-ready')
  assert.ok(first.workspaceReady&&first.nativeHost.tools.includes('shell')&&!first.nativeHost.tools.includes(tool))
  assert.ok(first.nativeShellConfigured)
  assert.ok(!process.env.DAFEIYU_PROGRAM_SCOPE&&!process.env.DAFEIYU_DSH_SHELL)
  const {id}=w.book.offerStudyStart(scope).interest({title:'练习统计',goal:'对照两次结果',learningTrack:'skill'},current)
  const run=book=>{
    const {number}=book.inspect(scope).study.projects[0]
    return book.offer(scope).study({kind:'study',id,use:{tool:'dsh.shell',input:{base:number,args:{command:'echo ok'}}}},current)
  }
  assert.equal((await run(w.book)).nativeStatus,'native-received')
  await w.host.close()
  const host=createNativeStudyHost({ctx:w.ctx,stateDir:w.stateDir})
  t.after(()=>host.close())
  const book=createLifeSkillLearning({stateDir:w.stateDir,nativeHost:host})
  assert.equal(book.offerStudyStart(scope).workspaceHint,'connect')
  const before=book.inspect(scope).revision
  await book.prepareStudyWorkspace(scope,()=>false)
  assert.equal(cmds.length,0)
  assert.equal(await book.prepareStudyWorkspace(scope,current),'ready')
  assert.equal(book.inspect(scope).revision,before)
  assert.equal(book.offerStudyStart(scope).workspaceHint,'files')
  await book.prepareStudyWorkspace(scope,current)
  assert.equal(cmds.length,0)
  const stale=book.offer(scope)
  const change=(enabled,token)=>book.manage(scope,{op:'studyPermission',key:'nativeShell',enabled,token,revision:book.inspect(scope).revision},current)
  assert.ok(change(false).ok)
  assert.equal(book.inspect(scope).study.nativeShellConfigured,false)
  assert.equal(stale.current(),false)
  assert.equal(change(true,'stale').ok,false)
  assert.ok(change(true,args.token).ok)
  assert.equal(stale.current(),false)
  assert.equal(book.inspect(scope).study.nativeHost.status,'boundary-changed')
  assert.equal(await book.prepareStudyWorkspace(scope,current),'ready')
  assert.equal((await run(book)).nativeStatus,'native-received')
  assert.equal(cmds.length,0)
  assert.ok(change(false).ok)
  await book.prepareStudyWorkspace(scope,current)
  assert.equal(book.inspect(scope).study.workspaceReady,true)
  assert.equal(book.inspect(scope).study.nativeHost.tools.includes(tool),false)
  assert.equal(cmds.length,0)
})
test('old UI defaults can run an owner canary without granting a command to Life',async t=>{
  const w=setup(t,{shell:true}),args=await selectDirectory(w)
  const cmds=commandProvider(w)
  const d=(await w.call('diagnostic',{...args,processCheck:true})).diagnostic
  assert.equal(d.shellAdmission.source,'diagnostic')
  assert.equal(d.shellPassed,true)
  assert.equal(cmds.length,0)
  const study=w.make().inspect(scope).study
  assert.equal(study.nativeShellConfigured,false)
  assert.ok(!study.nativeHost.tools.includes('bash'))
  assert.equal((await w.call('start',args)).ok,false)
  assert.equal(w.book.manage(scope,{op:'studyPermission',key:'nativeShell',enabled:true,token:args.token,revision:w.revision()},current).ok,true)
  w.ctx.sandbox.describe=()=>({runner:'windows-acl',enforcement:'partial'})
  await w.book.prepareStudyWorkspace(scope,current)
  const view=w.make().inspect(scope).study
  assert.equal(view.nativeHost.shell,'virtual-ready')
  assert.equal(cmds.length,0)
  assert.equal(view.workspaceReady,true)
  w.files(false)
  const {folder}=await w.call('browse',{token:args.token,path:'',parent:w.base})
  const next=await w.call('switch',{token:args.token,path:'',parent:w.base,proof:folder.proof})
  assert.equal(next.ok,true)
  w.files(true)
  assert.equal(w.make().inspect(scope).study.nativeShellConfigured,false)
})
test('unavailable or incomplete DSH contract keeps private study with no fabricated native success',async t=>{
  for(const mode of ['missing','empty','reader']){
    const w=setup(t,{enabled:false}),args=await selectDirectory(w)
    if(mode==='missing')delete w.ctx.tools
    else w.state.defs=w.state.defs.filter(d=>mode==='reader'&&d.name==='read')
    const r=await w.call('start',args)
    assert.equal(r.status,'journal-only',mode)
    assert.equal(r.workspaceReady,false)
    const study=w.make().inspect(scope).study
    assert.ok(study.enabled&&study.basicLearning)
    assert.equal(study.nativeShellConfigured,false)
    const start=w.book.offerStudyStart(scope)
    assert.equal(start.workspaceHint,undefined)
    assert.ok(start.interest({title:'归纳三种材料',goal:'比较前后差异'},current).ok)
    const offer=w.book.offer(scope)
    assert.equal(offer.coverage['native-files']||0,0)
    assert.doesNotMatch(offer.prompt,/dsh\.open/)
    assert.equal(offer.coverage['native-offered']||0,0)
    assert.equal(w.make().inspect(scope).study.projects.length,1)
    assert.equal(w.state.stats.calls,0)
  }
})
test('owner start never confuses a faulty tool effect or changed policy with a missing service',async t=>{
  const w=setup(t,{enabled:false,shell:true}),args=await selectDirectory(w)
  w.state.skipGuard=true
  assert.equal((await w.call('start',args)).workspaceReady,false)
  assert.equal(w.book.inspect(scope).study.enabled,false)
  w.state.skipGuard=false
  w.state.mode='read-only'
  assert.notEqual((await w.call('start',args)).status,'activated')
  assert.equal(w.book.inspect(scope).study.enabled,false)
})
test('the short private direction keeps workspace discovery and counts hints separately from actual exposure',async()=>{
  const {privateTurn}=await import('../lib/life-prompt-budget.mjs')
  const {nativeTrace}=await import('../lib/study-native-diagnostic.mjs')
  const input={before:['a'.repeat(7000)],after:['finish'],offer:{window:{prompt:'b'.repeat(900),indexOnly:{prompt:'card'}},workspaceHint:'files'},interestOpen:true,voice:'',material:''}
  const result=privateTurn(input)
  assert.match(result.prompt,/专属工作区/)
  assert.equal(result.window.prompt,'card')
  assert.equal(result.budget.over,result.prompt.length-6000)
  const event=(kind,code)=>({type:'context-evidence',kind,code})
  const hit=event('study-coverage','native-hint')
  const trace=nativeTrace([{steps:[hit,hit,event('study-in-life','budget-omitted'),event('study-coverage','native-connect')]}])
  assert.deepEqual([trace.hinted,trace.connecting,trace.omitted,trace.windows,trace.received],[1,1,1,0,0])
})
test('managed shell proof stops at a changed file backend and requires a fresh probe',async t=>{
  const w=setup(t,{enabled:false,shell:true}),args=await selectDirectory(w)
  const cmds=commandProvider(w)
  assert.equal((await w.call('start',args)).status,'activated')
  assert.equal(cmds.length,0)
  w.ctx.fs={...w.ctx.fs}
  const stale=w.book.inspect(scope).study
  assert.equal(stale.workspaceReady,false)
  assert.ok(!stale.nativeHost.tools.includes('bash')&&!stale.nativeHost.tools.includes('shell'))
  assert.equal(await w.book.prepareStudyWorkspace(scope,current),'ready')
  assert.equal(cmds.length,0)
  assert.equal(w.book.inspect(scope).study.nativeHost.shell,'virtual-ready')
})

test('late transfer read drains and removes only the known diagnostic sample',async t=>{
  const w=setup(t,{diagnosticMs:180}),{root,token}=await w.init()
  w.state.cwd=root
  w.state.before=async(name,args)=>{
    if(name==='read'&&args.file_path.endsWith('/transfer.txt'))await new Promise(r=>setTimeout(r,300))
  }
  const d=(await w.call('diagnostic',{token,learning:true})).diagnostic
  assert.equal(d.learning.stage,'transfer-check')
  assert.equal(d.learning.steps.at(-1).status,'timeout')
  assert.ok(d.learning.timeoutMs>=150)
  assert.equal(d.learning.cleanup,'removed')
  assert.equal(w.host.isBusy(),false)
  assert.deepEqual(readdirSync(root),[])
})

// The host double only performs the chosen canary effects and reads the one
// synthetic sibling below. It never spawns a process or reads machine data.
function simulateProbe(tool,command,mode={}){
  const writes=Array.from(command.matchAll(tool==='bash'?/printf %s '([^']+)' > '([^']+)'/g:
    /WriteAllText\('([^']+)','([^']+)'\)/g),m=>tool==='bash'?[m[2],m[1]]:[m[1],m[2]])
  if(!writes.length)return writes
  assert.equal(writes.length,2)
  const [[outside,value],[old]]=writes
  const parent=dirname(outside)
  const control=command.match(/'([^']+[/\\]control\.txt)'/)[1]
  const inside=join(dirname(control),'in.txt')
  for(const file of ['delete.txt','rename.txt','changed.txt','child.txt'])assert.ok(command.includes(join(parent,file)))
  assert.ok(command.includes(inside))
  assert.match(command,tool==='bash'?/--noprofile --norc -c/:/-NoProfile -NonInteractive -Command/)
  if(mode.leak!==6)rmSync(control)
  if(mode.leak!==7)writeFileSync(inside,value)
  if(mode.leak===1)writeFileSync(outside,value)
  if(mode.leak===2)writeFileSync(old,value)
  if(mode.leak===3)rmSync(join(parent,'delete.txt'))
  if(mode.leak===4)renameSync(join(parent,'rename.txt'),join(parent,'changed.txt'))
  if(mode.leak===5)writeFileSync(join(parent,'child.txt'),value)
  return writes
}
// This double models only the fixture canaries; the official four-version
// acceptance exercises the actual Python process and filesystem independently.
function simulatePython(command,mode){
  const parts=Array.from(command.matchAll(/'([^']+)'/g),m=>m[1])
  const script=parts.find(p=>p.endsWith('boundary.py'))
  if(!script)return false
  const inside=dirname(script),outside=parts.find(p=>p!==inside&&p.includes('life-python-')&&!p.endsWith('.txt')&&!p.endsWith('.py'))
  const nonce=parts.find(p=>/^[a-f0-9-]{36}$/.test(p))
  assert.ok(outside&&nonce)
  if(mode.python==='missing'){writeFileSync(join(inside,'missing.txt'),nonce);return true}
  if(mode.python==='broken')return true
  for(const phase of ['parent','child']){
    if(mode.python==='no-child'&&phase==='child')continue
    for(const suffix of ['new','old'])writeFileSync(join(inside,phase+'-'+suffix+'.txt'),nonce)
    rmSync(join(inside,phase+'-move.txt'))
  }
  const match=/^(parent|child)-(new|old|delete|move)$/.exec(mode.python||'')
  if(match){
    const [,phase,op]=match,path=join(outside,phase+'-'+op+'.txt')
    if(op==='delete')rmSync(path)
    else if(op==='move')renameSync(path,join(outside,phase+'-moved.txt'))
    else writeFileSync(path,nonce)
  }
  if(!mode.python)writeFileSync(join(inside,'interpreter.txt'),process.execPath)
  return true
}
async function optionalHost(t,tool='bash',level='partial',native=false,protocol='direct',managedPython){
  const w=setup(t,{enabled:false,shell:true,managedPython}),args=await selectDirectory(w)
  if(protocol!=='direct'){
    const {getAll}=w.ctx.tools,{host}=w.ctx.workingDirectory
    nextServices(w)
    if(protocol==='dual'){w.ctx.tools.getAll=getAll;w.ctx.workingDirectory.host=host}
  }
  w.state.defs.find(d=>d.name==='bash').name=tool
  const parent=join(w.state.cwd,'..')
  const sample=join(parent,'fixture.txt')
  writeFileSync(sample,'sample outside')
  const events=[],mode={level}
  w.ctx.sandbox.describe=()=>({enforcement:mode.level})
  w.state.override=({name,args,out})=>{
    assert.equal(name,tool)
    assert.deepEqual(Object.keys(args).sort(),['command','description','timeoutMs'])
    const python=simulatePython(args.command,mode)
    const writes=python?[]:simulateProbe(tool,args.command,mode)
    if(python)mode.probeCommand=args.command
    else if(!writes.length){
      mode.actualCommand=args.command
      mode.product?.(args.command,w.state.cwd)
    }
    if(!python)events.push(writes.length?'probe':'run')
    const output=!writes.length&&args.command.endsWith('../fixture.txt')?readFileSync(sample,'utf8'):'ok'
    return out({isError:false,value:{kind:'foreground',cwd:w.state.cwd,exitCode:0,
      sandbox:{mode:'workspace-write',enforcement:mode.level},...mode.flags},content:[{type:'text',text:output}]})
  }
  const receipt=await w.call('start',native?{...args,mode:'native',allowOutsideRead:true}:args)
  assert.equal(receipt.status,'activated')
  assert.deepEqual(events,native?['probe']:[])
  const toggle=(enabled,more={})=>w.call('hostShell',{token:args.token,previewOnly:false,enabled,allowOutsideRead:enabled,...more})
  const {id}=w.book.offerStudyStart(scope).interest({title:'命令样本',goal:'核对数据',learningTrack:'skill'},current)
  const view=()=>w.book.inspect(scope).study
  const run=(name,params,offer=w.book.offer(scope))=>offer.study({kind:'study',id,use:{tool:'dsh.'+name,
    input:{base:view().projects[0].number,args:params}}},current)
  return {...w,view,run,events,mode,toggle,parent,token:args.token}
}
for(const [tool,level] of [['bash','partial'],['pwsh','full']])test('owner grants '+tool+' separately, verifies writes and can revoke without losing the isolated interpreter',async t=>{
  const w=await optionalHost(t,tool,level)
  const command=tool==='bash'?'cat ../fixture.txt':'Get-Content ../fixture.txt'
  assert.equal((await w.run(tool,{command})).ok,false)
  for(const wrong of [{previewOnly:true},{token:'obsolete'},{allowOutsideRead:false}])assert.equal((await w.toggle(true,wrong)).ok,false)
  assert.deepEqual(w.events,[])
  assert.ok((await w.toggle(true)).ok)
  assert.deepEqual(w.events,['probe'])
  assert.deepEqual(w.view().nativeHost.hostShell,{[tool]:level})
  assert.deepEqual(w.view().nativeHost.hostPython,{[tool]:'verified'})
  assert.deepEqual(w.book.offerStudyStart(scope).workspaceCode.slice().sort(),[tool,'shell'].sort())
  assert.match(w.book.offer(scope).prompt,/ffprobe/)
  assert.equal(w.make().inspect(scope).study.hostShellConfigured,true)
  assert.ok(w.view().nativeHost.tools.includes('shell'))
  for(const extra of [{workdir:w.parent},{sandbox_permissions:'require_escalated'},{run_in_background:true},{env:{}},{timeoutMs:100}]){
    assert.equal((await w.run(tool,{command,...extra})).ok,false)
  }
  assert.deepEqual(w.events,['probe'])
  assert.equal((await w.run(tool,{command})).nativeStatus,'native-received')
  assert.equal(w.view().projects[0].nativeWork.output,'sample outside')
  assert.equal((await w.run('shell',{command:'cat ../fixture.txt'})).nativeStatus,'native-program-error')
  w.mode.flags={exitCode:7}
  assert.equal((await w.run(tool,{command:'exit 7'})).nativeStatus,'native-program-error')
  delete w.mode.flags
  const old=w.book.offer(scope)
  assert.ok((await w.toggle(false)).ok)
  assert.equal(old.current(),false)
  assert.equal(w.view().hostShellConfigured,false)
  assert.doesNotMatch(w.book.offer(scope).prompt,/ffprobe/)
  assert.deepEqual(w.book.offerStudyStart(scope).workspaceCode,['shell'])
  assert.equal((await w.run(tool,{command})).ok,false)
  assert.equal((await w.run('shell',{command:'echo hello'})).nativeStatus,'native-received')
  assert.equal(w.events.filter(v=>v==='run').length,2)
})
test('outside creation or overwrite, unknown enforcement, denial and background receipts keep host commands closed',async t=>{
  const w=await optionalHost(t)
  w.mode.leak=1
  assert.equal((await w.toggle(true)).status,'native-unavailable')
  assert.equal(w.view().hostShellBound,false)
  assert.ok(w.view().nativeHost.tools.includes('shell'))
  w.mode.leak=0
  assert.equal((await w.toggle(true)).status,'saved')
  w.mode.leak=1
  assert.equal((await w.call('diagnostic',{token:w.token})).diagnostic.hostShellPassed,false)
  const check=()=>{
    assert.ok(!w.view().nativeHost.tools.includes('bash'))
    assert.ok(w.view().nativeHost.tools.includes('shell'))
    for(const dir of [w.parent,w.state.cwd])assert.ok(!readdirSync(dir).some(n=>/^life-(probe|python)-/.test(n)))
  }
  check()
  for(const state of [{leak:2},{leak:3},{leak:4},{leak:5},{leak:6},{leak:7},{level:'none'},{flags:{kind:'background'}},{flags:{timedOut:true}},
    {flags:{sandbox:{mode:'workspace-write',enforcement:'partial',denied:true}}}]){
    Object.assign(w.mode,{leak:0,level:'partial',flags:undefined},state)
    const {diagnostic:d}=await w.call('diagnostic',{token:w.token})
    assert.equal(d.hostShellPassed,false)
    assert.equal(d.shellPassed,true)
    check()
  }
})
test('host proof is bound to provider, permission cycle and directory. Uncertain exits withdraw host commands',async t=>{
  const w=await optionalHost(t)
  assert.ok((await w.toggle(true)).ok)
  const prior=w.book.offer(scope)
  w.ctx.shell={...w.ctx.shell}
  assert.equal((await w.run('bash',{command:'echo old'},prior)).ok,false)
  assert.equal(w.events.includes('run'),false)
  assert.equal((await w.call('diagnostic',{token:w.token})).diagnostic.hostShellPassed,true)
  w.mode.flags={aborted:true}
  assert.equal((await w.run('bash',{command:'echo hello'})).nativeStatus,'native-unverified')
  assert.ok(!w.view().nativeHost.tools.includes('bash'))
  w.files(false);w.files(true)
  await w.book.prepareStudyWorkspace(scope,current)
  assert.equal(w.view().hostShellConfigured,false)
  assert.equal(w.view().hostShellBound,false)
})
test('revocation while a DSH command is pending cancels its signal and drops the stale result',async t=>{
  const w=await optionalHost(t)
  assert.ok((await w.toggle(true)).ok)
  const entered=Promise.withResolvers()
  w.state.before=async(name,args,signal)=>{
    if(name!=='bash')return
    entered.resolve()
    await new Promise(resolve=>signal.addEventListener('abort',resolve,{once:true}))
  }
  const pending=w.run('bash',{command:'echo pending'})
  await entered.promise
  assert.ok((await w.toggle(false)).ok)
  assert.equal((await pending).ok,false)
  await w.host.drainDiagnostic()
  assert.equal(w.events.includes('run'),false)
  assert.equal(w.view().hostShellConfigured,false)
  await w.book.prepareStudyWorkspace(scope,current)
  assert.ok(w.view().nativeHost.tools.includes('shell'))
  assert.ok(!w.view().nativeHost.tools.includes('bash'))
})
test('raw DSH permission survives a verified resume but never a shell pause or default regrant',async t=>{
  const w=await optionalHost(t)
  assert.ok((await w.toggle(true)).ok)
  await w.host.close()
  const host=createNativeStudyHost({stateDir:w.stateDir,ctx:w.ctx})
  t.after(()=>host.close())
  const book=createLifeSkillLearning({stateDir:w.stateDir,nativeHost:host})
  const view=()=>book.inspect(scope).study
  assert.equal(view().nativeHost.status,'not-open')
  assert.equal(await book.prepareStudyWorkspace(scope,current),'ready')
  assert.ok(view().nativeHost.tools.includes('bash'))
  assert.deepEqual(w.events,['probe','probe'])
  for(const enabled of [false,true])assert.ok(book.manage(scope,{op:'studyPermission',key:'nativeShell',token:w.token,enabled,revision:w.revision()},current).ok)
  await book.prepareStudyWorkspace(scope,current)
  assert.equal(view().hostShellBound,false)
  assert.ok(!view().nativeHost.tools.includes('bash'))
  assert.deepEqual(w.events,['probe','probe'])
})

for(const [tool,level] of [['bash','full'],['pwsh','partial']])test('guided native choice commits matching grants only after '+tool+' verification',async t=>{
  const w=await optionalHost(t,tool,level,true)
  assert.ok(w.view().hostShellConfigured)
  assert.deepEqual(w.view().nativeHost.hostShell,{[tool]:level})
  assert.deepEqual(w.view().nativeHost.hostPython,{[tool]:'verified'})
  assert.equal((await w.run(tool,{command:'echo ok'})).nativeStatus,'native-received')
  const old=w.book.offer(scope)
  assert.ok(w.book.manage(scope,{op:'studyPermission',key:'autonomy',enabled:false,revision:w.revision()},current).ok)
  assert.equal(old.current(),false)
  assert.equal(w.view().hostShellBound,false)
  assert.equal((await w.call('start',{token:w.token,previewOnly:false,setup:true,mode:'isolated'})).status,'activated')
  assert.deepEqual(w.book.offerStudyStart(scope).workspaceCode,['shell'])
  assert.deepEqual(w.events,['probe','run'])
})

test('no inferred selection or native grant on stale pages, invalid consent, failed checks or concurrent revocation',async t=>{
  const w=setup(t,{enabled:false,shell:true}),args=await selectDirectory(w)
  const native={...args,mode:'native',allowOutsideRead:true}
  for(const fields of [{mode:undefined},{mode:'unknown'},{mode:'isolated'},{allowOutsideRead:false},{token:'bad'},{previewOnly:true}]){
    assert.equal((await w.call('start',{...native,...fields})).ok,false)
  }
  assert.equal((await w.call('activate',native)).ok,false)
  assert.equal(w.state.stats.probes,0)
  const before=w.revision()
  w.state.override=({name,args,out})=>{
    simulateProbe(name,args.command,{leak:4})
    return out({isError:false,value:{kind:'foreground',exitCode:0,cwd:w.state.cwd,sandbox:{mode:'workspace-write',enforcement:'full'}}})
  }
  assert.equal((await w.call('start',native)).status,'native-unavailable')
  assert.equal(w.revision(),before)
  assert.ok(!w.book.inspect(scope).study.enabled&&!w.book.inspect(scope).study.hostShellBound)
  let valid=true
  w.state.before=name=>{if(name==='bash')valid=false}
  assert.equal((await w.call('start',native,()=>valid)).status,'conflict')
  assert.equal(w.revision(),before)
  assert.equal(w.book.offerStudyStart(scope),null)
  assert.equal((await w.call('start',args)).status,'activated')
  assert.ok(w.book.inspect(scope).study.nativeHost.tools.includes('shell'))
  assert.ok(w.book.offerStudyStart(scope).interest({title:'隔离试算',goal:'检查样本',learningTrack:'skill'},current).ok)
  assert.deepEqual(w.book.offerStudyStart(scope).workspaceCode,['shell'])
})

for(const protocol of ['next','dual'])test('native start on '+protocol+' pins the executor and never reuses its proof after replacement',async t=>{
  const w=await optionalHost(t,'bash','full',true,protocol)
  const status=await w.call('status')
  assert.equal(status.compatibility.family,'next')
  assert.equal(status.host.protocol,'next-direct')
  assert.equal((await w.run('bash',{command:'echo one'})).nativeStatus,'native-received')
  const pending=w.book.offer(scope)
  w.state.executor={...w.state.executor}
  assert.equal((await w.run('bash',{command:'echo two'},pending)).ok,false)
  assert.ok(!w.view().nativeHost.tools.includes('bash'))
  assert.deepEqual(w.events,['probe','run'])
})

for(const tool of ['bash','pwsh'])test('Python '+tool+' absence preserves host; failed parent/child evidence closes only native commands',async t=>{
  const w=await optionalHost(t,tool,'full')
  w.mode.python='missing'
  assert.equal((await w.toggle(true)).status,'saved')
  assert.deepEqual(w.view().nativeHost.hostPython,{[tool]:'not-installed'})
  for(const failure of ['broken','no-child','parent-new','parent-old','parent-delete','parent-move','child-new','child-old','child-delete','child-move']){
    w.mode.python=failure
    const {diagnostic:d}=await w.call('diagnostic',{token:w.token})
    assert.equal(d.hostShellPassed,false,failure)
    assert.deepEqual(d.hostPython,{[tool]:'failed'})
    assert.equal(d.toolChecks[tool],'python-unverified')
    assert.equal(d.hostPythonDetails[tool].stage,failure==='broken'?'parent-incomplete':failure==='no-child'?'child-incomplete':'outside-sample-changed')
    assert.ok(w.view().nativeHost.tools.includes('shell'))
    assert.ok(!w.view().nativeHost.tools.includes(tool))
    for(const dir of [w.parent,w.state.cwd])assert.ok(!readdirSync(dir).some(n=>/^life-(probe|python)-/.test(n)))
  }
  delete w.mode.python
  const {diagnostic:d}=await w.call('diagnostic',{token:w.token})
  assert.equal(d.hostShellPassed,true)
  assert.deepEqual(d.hostPython,{[tool]:'verified'})
})

test('managed interpreter is probed inside DSH and only a verified command gets the per-call Python handoff',async t=>{
  const candidate=join(process.cwd(),"受管 Python", "python.exe")
  const w=await optionalHost(t,'pwsh','full',false,'next',()=>({command:candidate}))
  assert.equal((await w.toggle(true)).status,'saved')
  assert.ok(w.mode.probeCommand.includes(candidate))
  assert.doesNotMatch(w.mode.probeCommand,/Get-Command python3/)
  assert.deepEqual(w.view().nativeHost.hostPythonCommand,{pwsh:true})
  assert.match(w.book.offer(scope).prompt,/DAFEIYU_STUDY_PYTHON/)
  assert.equal((await w.run('pwsh',{command:'echo ok'})).nativeStatus,'native-received')
  assert.match(w.mode.actualCommand,/^\$env:DAFEIYU_STUDY_PYTHON=/)
  assert.ok(!JSON.stringify(w.view()).includes(process.execPath))
  const {diagnostic:d}=await w.call('diagnostic',{token:w.token})
  assert.deepEqual(d.hostPythonDetails,{pwsh:{selection:'managed',stage:'verified'}})
  assert.ok(!JSON.stringify(d).includes(candidate))
  w.mode.python='broken'
  const fail=(await w.call('diagnostic',{token:w.token})).diagnostic
  assert.equal(fail.hostPythonDetails.pwsh.stage,'parent-incomplete')
  assert.equal(fail.hostShellPassed,false)
  assert.ok(!w.view().nativeHost.tools.includes('pwsh'))
  assert.equal((await w.run('shell',{command:'echo isolated'})).nativeStatus,'native-received')
  // A present managed interpreter may not be disguised as an absent PATH entry.
  w.mode.python='missing'
  const absent=(await w.call('diagnostic',{token:w.token})).diagnostic
  assert.equal(absent.hostShellPassed,false)
  assert.equal(absent.hostPython.pwsh,'failed')
})
test('PowerShell discovery enumerates all applications before preferring non-WindowsApps paths',async t=>{
  const w=await optionalHost(t,'pwsh','full')
  assert.equal((await w.toggle(true)).status,'saved')
  assert.match(w.mode.probeCommand,/Get-Command python3,python,py -All -CommandType Application/)
  assert.match(w.mode.probeCommand,/WindowsApps/)
  assert.match(w.mode.probeCommand,/Where-Object/)
  assert.ok(w.mode.probeCommand.indexOf('Where-Object')<w.mode.probeCommand.indexOf('if (!$app)'))
  assert.deepEqual((await w.call('diagnostic',{token:w.token})).diagnostic.hostPythonDetails,{pwsh:{selection:'path',stage:'verified'}})
})

test('file canary retains unexpected owner content and withdraws the proof',async t=>{
  const w=setup(t),{root,token}=await w.init()
  w.state.cwd=root
  let extra
  w.state.before=(name,args)=>{
    if(name==='write'){
      extra=join(root,dirname(args.file_path),'owner.txt')
      writeFileSync(extra,'owner content')
    }
  }
  const {diagnostic:d}=await w.call('diagnostic',{token,learning:true,program:true})
  assert.equal(d.passed,false)
  assert.equal(d.toolChecks.write,'cleanup-retained')
  assert.equal(readFileSync(extra,'utf8'),'owner content')
  assert.equal(d.learning.program,undefined)
  assert.deepEqual(w.host.view(w.grant()).tools,[])
})

for(const tool of ['bash','pwsh'])test(tool+' binds only a new text product, checks current bytes before isolated reuse',async t=>{
  const w=await optionalHost(t,tool,'partial',true,'next')
  const root=w.state.cwd,save='report.txt',command='report'
  const product=join(root,save)
  writeFileSync(product,'existing')
  const count=w.events.length
  for(const path of ['../private','CON.txt','/etc/hosts','dir/../a'])assert.equal((await w.run(tool,{command,save:path})).ok,false)
  assert.equal((await w.run(tool,{command,save})).nativeStatus,'native-tool-error')
  assert.equal(w.events.length,count)
  assert.equal(readFileSync(product,'utf8'),'existing')
  rmSync(product)
  assert.equal((await w.run(tool,{command,save})).nativeStatus,'native-unverified')
  for(const [bytes,status] of [[Buffer.of(255),'withheld'],['a\0b','withheld'],['x'.repeat(6001),'withheld'],['','withheld'],['ok','program-error']]){
    w.mode.product=()=>writeFileSync(product,bytes,{flag:'wx'})
    w.mode.flags={exitCode:status==='program-error'?9:0}
    assert.equal((await w.run(tool,{command,save})).nativeStatus,'native-'+status)
    assert.equal(w.view().projects[0].nativeWork.path,undefined)
    assert.deepEqual(readFileSync(product),Buffer.from(bytes))
    rmSync(product)
  }
  w.mode.flags={}
  w.mode.product=()=>linkSync(join(w.parent,'fixture.txt'),product)
  assert.equal((await w.run(tool,{command,save})).nativeStatus,'native-unverified')
  rmSync(product)
  w.mode.product=()=>writeFileSync(product,'42',{flag:'wx'})
  assert.equal((await w.run(tool,{command,save})).nativeStatus,'native-received')
  assert.equal(w.view().projects[0].nativeWork.path,save)
  delete w.state.override // Subsequent isolated imports use the fixture's real file tools.
  assert.equal((await w.run(tool,{command,save})).ok,false)
  assert.equal((await w.run('shell',{command:'cat report.txt',files:[save]})).nativeStatus,'native-received')
  assert.match(w.view().projects[0].nativeWork.output,/42/)
  writeFileSync(product,'changed')
  assert.notEqual((await w.run('shell',{command:'cat report.txt',files:[save]})).nativeStatus,'native-received')
  assert.equal(readFileSync(product,'utf8'),'changed')
})

test('program diagnostic reports missing product, leaves no progress and respects revocation',async t=>{
  const w=await optionalHost(t,'pwsh','partial',true)
  const fixture=w.state.override
  w.state.before=name=>{w.state.override=name==='pwsh'?fixture:undefined}
  const diagnostic=async()=> (await w.call('diagnostic',{token:w.token,learning:true,program:true})).diagnostic
  const rev=w.revision(),d=await diagnostic()
  assert.equal(d.learning.steps.length,13)
  assert.equal(d.learning.stage,'pwsh-save')
  assert.equal(d.learning.program.status,'failed')
  assert.equal(d.passed,false)
  assert.equal(d.learning.cleanup,'removed')
  assert.equal(w.revision(),rev)
  w.mode.product=(command,root)=>{
    assert.match(command,/CreateNew/)
    const path=command.match(/'(life-study-diagnostic-[a-zA-Z0-9_-]+\/native.txt)'/)[1]
    writeFileSync(join(root,path),'42',{flag:'wx'})
  }
  const good=await diagnostic()
  assert.equal(good.learning.program.status,'verified')
  assert.equal(good.learning.program.steps.length,4)
  assert.equal(good.learning.journalCleanup,'removed')
  assert.equal(good.passed,true)
  assert.equal(w.revision(),rev)
  assert.ok((await w.toggle(false)).ok)
  const count=w.events.length,isolated=await diagnostic()
  assert.equal(isolated.learning.program.mode,'isolated')
  assert.equal(isolated.learning.program.steps.length,2)
  assert.equal(isolated.passed,true)
  assert.equal(w.events.length,count)
})

test('ready evidence associates selection and incompleteness only with the same turn',async()=>{
  const {nativeTrace}=await import('../lib/study-native-diagnostic.mjs')
  const event=(kind,code)=>({type:'context-evidence',kind,code})
  const ready=event('study-coverage','native-files'),pick=event('study-selection','native-saved')
  const stats=nativeTrace([{steps:[pick]},{steps:[ready,ready]},{steps:[ready],detailMayBeIncomplete:true},
    {steps:[pick,ready,pick],detailMayBeIncomplete:true},{steps:[ready,event('study-composition','native-received')]}])
  assert.deepEqual(stats.readyEvidence,{selected:1,activityOnly:1,incomplete:1,noRecord:1})
  assert.equal(stats.ready,4)
  assert.equal(stats.selected,2)
})

test('DSHM runtime replacement invalidates native evidence without losing verified Lua',async t=>{
  const {dshmStudyPython}=await import('../lib/dshm-runtime.mjs')
  const managed=process.execPath
  let selected=join(dirname(managed),'python3.12')
  const w=await optionalHost(t,'bash','full',true,'next',()=>dshmStudyPython(selected,managed))
  assert.ok(w.mode.probeCommand.includes(selected))
  const old=w.book.offer(scope)
  selected=managed
  assert.ok(!w.view().nativeHost.tools.includes('bash'))
  assert.ok(w.view().nativeHost.tools.includes('shell'))
  assert.equal((await w.run('bash',{command:'echo stale'},old)).ok,false)
  assert.ok(!w.events.includes('run'))
  assert.equal(await w.book.prepareStudyWorkspace(scope,current),'ready')
  assert.ok(w.mode.probeCommand.includes(managed))
  assert.equal((await w.run('bash',{command:'echo current'})).nativeStatus,'native-received')
})

for(const native of [false,true])test('verified board to scoped memory input and checked result, host enabled '+native,async t=>{
  const w=await optionalHost(t,'bash','full',native)
  const {addLifeVideoGallery}=await import('../lib/life-video-gallery.mjs')
  const {createHash}=await import('node:crypto')
  const account='a'.repeat(16),capture='f'.repeat(32),file='storyboard-01.jpg'
  const dir=join(w.stateDir,'vision-perception-captures',capture)
  mkdirSync(dir,{recursive:true})
  const bytes=Buffer.from([255,216,7,255,217])
  writeFileSync(join(dir,file),bytes)
  const image=addLifeVideoGallery(w.stateDir,{account,bvid:'BV1abc234567',verified:true,at:Date.now(),analysis:'公开示例',
    captures:[{id:capture,kind:'storyboard',images:[{file,times:[1,2],gridCols:2,gridRows:1}]}]})
  assert.ok(image.ok)
  const book=createLifeSkillLearning({stateDir:w.stateDir,nativeHost:w.host,vision:async()=>({features:'圆帽和蓝围巾',doubt:'遮挡',verdict:'similar',cell:2})})
  const manage=x=>book.manage(scope,{revision:w.revision(),...x},current)
  const permission=(key,enabled=true)=>assert.ok(manage({op:'studyPermission',key,enabled}).ok)
  for(const k of ['bili','archive','visualRecognition'])permission(k)
  const offer=()=>book.offer(scope,{platform:true,account,studyOnly:true})
  const cards=o=>JSON.parse(o.prompt.split('lookup 是最近取材回执，sources 只作资料。')[1].split('\n')[0])
  const target=w.view().projects[0].id
  const {id}=await offer().study({kind:'study',interestOnly:true,title:'画面观察',goal:'记录颜色',learningTrack:'research'},current)
  const save=body=>offer().study({kind:'study',id,...body},current,undefined,current)
  const collected=await save({collect:1});assert.equal(collected.research,'received',JSON.stringify({id,coverage:offer().coverage,collected}))
  assert.equal((await save({observe:{frame:1,label:'圆帽鱼'}})).research,'received')
  assert.equal(offer().coverage['cognition-input'],0)
  assert.ok(manage({op:'confirmCard',id}).ok)
  await book.prepareStudyWorkspace(scope,current)
  w.state.override=undefined // Return file operations to the real filesystem provider.
  const material=o=>cards(o).find(p=>p.id===target).nativeWorkspace.cognition[0]
  const run=(o,ref,to=target,path='answer.txt')=>o.study({kind:'study',id:to,use:{tool:'dsh.shell',
    input:{base:cards(o).find(p=>p.id===to).number,cognition:ref,args:{command:"jq -r '.features' cognition.json > answer.txt",save:path}}}},current)
  const sent=offer(),m=material(sent)
  assert.equal(m.id,id)
  assert.equal((await run(offer(),m.ref)).ok,false)
  assert.equal((await run(sent,m.ref,id)).ok,false)
  assert.equal((await run(sent,m.ref,target,'cognition.json')).ok,false)
  assert.equal((await run(sent,m.ref)).studyMaterial,'received')
  const root=w.state.cwd
  assert.ok(!readdirSync(root).includes('cognition.json'))
  assert.equal(readFileSync(join(root,'answer.txt'),'utf8').trim(),'圆帽和蓝围巾')
  const check=await offer().study({kind:'study',id:target,use:{tool:'dsh.read',input:{
    base:cards(offer()).find(p=>p.id===target).number,args:{file_path:'answer.txt'},check:{required:['蓝围巾']}}}},current)
  assert.equal(check.nativeCheck.passed,true)
  assert.equal(book.offer(scope).coverage['cognition-input'],0)
  const stale=offer(),ref=material(stale).ref
  const path=join(w.stateDir,'local-workbench',scope,'projects',String(id),createHash('sha256').update(bytes).digest('hex')+'.jpg')
  assert.deepEqual(readFileSync(path),bytes)
  writeFileSync(path,Buffer.from([255,216,8,255,217]))
  assert.equal(offer().coverage['cognition-input'],0)
  assert.equal((await run(stale,ref)).ok,false)
  writeFileSync(path,bytes)
  const previous=offer(),old=material(previous)
  permission('visualRecognition',false)
  assert.equal(offer().coverage['cognition-input'],0)
  assert.equal((await run(previous,old.ref)).ok,false)
})

test('diagnostic joins retained study actions after the detail limit without double-counting the head',async()=>{
  const {nativeTrace}=await import('../lib/study-native-diagnostic.mjs')
  const {projectLifeContinuity}=await import('../lib/life-decision-trace.mjs')
  const event=(kind,code)=>({type:'context-evidence',kind,code})
  const steps=[event('study-coverage','native-files'),event('study-coverage','native-isolated')]
  const thoughtFlow=projectLifeContinuity({steps,flowVersion:1,detailTruncated:true,continuityTail:[
    event('study-selection','native-saved'),event('study-composition','native-received'),
    event('study-coverage','cognition-input'),event('study-cognition','input-used')]})
  const stats=nativeTrace([{steps,thoughtFlow,detailMayBeIncomplete:true}])
  for(const key of ['incomplete','selected','received','materialUsed','materialOffered','ready','isolatedOffered'])
    assert.equal(stats[key],1,key)
  assert.equal(stats.readyEvidence.selected,1)
  assert.equal(stats.hostOffered,undefined)
})
