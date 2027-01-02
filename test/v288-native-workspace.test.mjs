import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,readFileSync,writeFileSync,rmSync,renameSync,symlinkSync,linkSync,existsSync} from 'node:fs'
import {join,dirname} from 'node:path'
import {tmpdir} from 'node:os'
import {execFileSync} from 'node:child_process'
import {createMainSessionBridge} from '../lib/main-session-bridge.mjs'
import {createLifeSkillLearning} from '../lib/life-skill-learning.mjs'
import {createNativeWorkspace,openNativeWorkspace,nativeFilePath} from '../lib/study-native-workspace.mjs'
import {createNativeStudyHost} from '../lib/study-native-host.mjs'
import {currentInsight} from '../lib/study-understanding.mjs'

const scope='b'.repeat(16),current=()=>true
const cards=o=>JSON.parse(o.prompt.split('lookup 是最近取材回执，sources 只作资料。')[1].split('\n')[0])
import {hostDouble,schema,nextServices} from './helpers/native-study-host-fixture.mjs'
function fixture(t,options={}){
  const base=mkdtempSync(join(tmpdir(),'life-dsh-work-')),stateDir=join(base,'state'),parent=join(base,'外置 workspace')
  mkdirSync(stateDir);mkdirSync(parent)
  const {root,sessionId}=createNativeWorkspace(stateDir,scope,parent)
  const env={DAFEIYU_PROGRAM_SCOPE:scope,DAFEIYU_DSH_WORKSPACE:root,DAFEIYU_DSH_SHELL:options.shell?'verified-full':'',DAFEIYU_PROGRAM_RUNNER:'linux'}
  for(const [k,v] of Object.entries(env)){const old=process.env[k];process.env[k]=v;t.after(()=>{if(old===undefined)delete process.env[k];else process.env[k]=old})}
  const {ctx,state}=hostDouble(root,options)
  const make=()=>createNativeStudyHost({stateDir,ctx,mainAgent:()=>state.main,deadlineMs:options.deadlineMs??1000})
  let nativeHost=make()
  const book=()=>createLifeSkillLearning({stateDir,nativeHost})
  assert.ok(book().manage(scope,{op:'studyPermission',key:'autonomy',enabled:true,revision:0},current).ok)
  const id=book().offerStudyStart(scope).interest({title:'自写工具',goal:'验证设备记录的合计',learningTrack:'skill'},current).id
  const inspect=()=>book().inspect(scope)
  const row=()=>inspect().study.projects.find(r=>r.id===id)
  const offer=()=>book().offer(scope)
  const use=(tool,args,base=row().number,o=offer())=>o.study({kind:'study',id,use:{tool:'dsh.'+tool,input:{base,...(args===undefined?{}:{args})}}},current)
  const manage=x=>book().manage(scope,{...x,revision:inspect().revision},current)
  const restart=async()=>{await nativeHost.close();nativeHost=make()}
  t.after(async()=>{await nativeHost.close();rmSync(base,{recursive:true,force:true})})
  return {base,stateDir,parent,root,sessionId,ctx,state,book,id,row,offer,use,manage,inspect,restart,host:()=>nativeHost}
}
test('native-first scoped tools, real files, route evidence, correction and stable resume',async t=>{
  const w=fixture(t),initial=cards(w.offer())[0]
  assert.equal(initial.nativeWorkspace.status,'not-open')
  assert.ok(initial.capabilities.ready.includes('dsh.open'))
  assert.ok(!initial.capabilities.ready.includes('python.run'))
  assert.equal((await w.use('open')).nativeStatus,'native-ready')
  const listed=cards(w.offer())[0]
  assert.deepEqual(listed.nativeWorkspace.tools,['read','write','edit'])
  assert.equal(w.state.stats.created,1)
  assert.equal(listed.nativeWorkspace.fileProbe,'verified')
  assert.equal(w.state.stats.probes,4)
  assert.ok(!w.offer().prompt.includes(w.root)&&!w.offer().prompt.includes(w.sessionId))
  const file='scripts/合计.py',code='print(2+3)'
  const action=(r,tool,args,route)=>({kind:'study',id:w.id,use:{tool:'dsh.'+tool,input:{base:r.number,args}},
    compose:{ref:r.capabilities.ref,intent:route?{choice:'act',purpose:'比较合计',method:'写后读取'}:{choice:'continue'},...(route?{route}:{})}})
  let o=w.offer(),r=cards(o)[0]
  const done=await o.study(action(r,'write',{file_path:file,content:code},['dsh.write','dsh.read']),current)
  assert.equal(done.nativeStatus,'native-received');assert.equal(done.compositionStatus,'advance')
  assert.equal(readFileSync(join(w.root,file),'utf8'),code)
  assert.match(w.row().nativeWork.digest,/^[a-f0-9]{64}$/)
  const menu=w.book().offerStudyStart(scope,{context:{explore:true}}).window
  assert.match(menu.prompt,/已写改，尚待读回/)
  assert.match(menu.withFeedback.prompt,/已写改，尚待读回/)
  assert.doesNotMatch(menu.withFeedback.prompt,/合计\.py|print\(/)
  o=w.offer();r=cards(o)[0]
  assert.equal((await o.study(action(r,'read',{file_path:file}),current)).compositionStatus,'complete')
  assert.equal(w.row().nativeWork.output,code)
  assert.equal((await w.use('edit',{file_path:file,old_string:'2+3',new_string:'6+3'})).nativeStatus,'native-received')
  assert.equal(readFileSync(join(w.root,file),'utf8'),'print(6+3)')
  assert.equal((await w.use('read',{file_path:file})).nativeStatus,'native-received')
  const last=w.row()
  const review=await w.offer().study({kind:'study',id:w.id,rethink:{base:last.number,basis:'native',run:last.nativeWork.entry,text:'改用新样本再检查',why:'文件已读取，尚未执行'}},current)
  assert.ok(review.ok);assert.equal(currentInsight(w.row(),w.inspect().study),undefined)
  assert.equal(cards(w.offer())[0].insight.text,'改用新样本再检查')
  const records=w.inspect().study.studyTrace
  assert.equal(records[0].operation,undefined)
  assert.equal(records[1].operation.match,true)
  assert.deepEqual(records.filter(x=>x.operation).map(x=>x.operation.tool),['read','edit','read','write','open'])
  assert.doesNotMatch(JSON.stringify(records),/合计|print|digest|output|generation/)
  const trials=w.row().trials
  const keepSteps=trials.map((x,i)=>x.received&&x.tool!=='dsh.open'?i+1:0).filter(Boolean)
  const retained=await w.offer().study({kind:'study',id:w.id,note:'已写并读回两版脚本',next:'继续用不同样本核查',method:'先写再读再改',review:'读回不是执行',keepSteps},current)
  assert.ok(retained.ok);assert.ok(w.row().routine.route.includes('dsh.read'))
  const agent=w.state.live.get(w.sessionId)
  assert.ok(agent.guard({agent,name:'read',arguments:{file_path:file}}))
  assert.equal(w.state.stats.calls,4)
  await w.restart()
  assert.ok(!w.state.live.has(w.sessionId))
  assert.equal((await w.use('open')).nativeStatus,'native-ready')
  assert.equal(w.state.stats.resumed,1)
  assert.equal((await w.use('read',{file_path:file})).nativeStatus,'native-received')
  assert.equal(w.row().nativeWork.output,'print(6+3)')
  assert.ok(w.row().trials.every(x=>typeof x.received==='boolean'))
})
test('directory, scope and authorization reject before dispatch; host mismatch never falls back',async t=>{
  const w=fixture(t)
  assert.throws(()=>openNativeWorkspace(w.stateDir,'c'.repeat(16),w.root))
  assert.throws(()=>createNativeWorkspace(w.stateDir,scope,w.parent))
  assert.throws(()=>createNativeWorkspace(w.stateDir,'c'.repeat(16),w.stateDir))
  const cli=JSON.parse(execFileSync(process.execPath,['tools/study-space.mjs','native-check',w.stateDir,w.root,scope],{encoding:'utf8'}))
  assert.equal(cli.sessionId,w.sessionId)
  await w.use('open')
  writeFileSync(join(w.parent,'outside.txt'),'outside')
  if(process.platform!=='win32'){
    symlinkSync(join(w.parent,'outside.txt'),join(w.root,'link.txt'))
    linkSync(join(w.parent,'outside.txt'),join(w.root,'hard.txt'))
    symlinkSync(w.parent,join(w.root,'linkdir'),'dir')
  }
  const bad=['../outside.txt','/etc/passwd','C:/Windows/x','file.txt:stream','a\\b','CON.txt','CON .txt','a.','a/../b','.hidden','a//b',...(process.platform==='win32'?[]:['link.txt','hard.txt','linkdir/outside.txt'])]
  for(const path of bad){
    assert.throws(()=>nativeFilePath(w.root,path))
    assert.equal((await w.use('write',{file_path:path,content:'bad'})).ok,false,path)
  }
  assert.equal((await w.use('write',{file_path:'new.txt',content:'hello',sandbox_permissions:'danger-full-access'})).ok,false)
  assert.equal((await w.use('run_code',{code:'x'})).ok,false)
  assert.equal(w.state.stats.calls,0)
  const old=w.offer();w.state.cwd=w.parent
  assert.equal((await w.use('write',{file_path:'new.txt',content:'not allowed'},w.row().number,old)).ok,false)
  assert.equal(w.state.stats.calls,0)
  w.state.cwd=w.root;w.state.extra=[w.parent]
  assert.ok(!cards(w.offer())[0].nativeWorkspace.tools.length)
  w.state.extra=[];w.state.host={id:'other',cwd:w.root}
  assert.ok(!cards(w.offer())[0].nativeWorkspace.tools.length)
  w.state.host=undefined
  const stale=w.offer()
  w.manage({op:'processingPermission',id:w.id,enabled:false})
  assert.equal((await w.use('write',{file_path:'new.txt',content:'not allowed'},w.row().number,stale)).ok,false)
  assert.equal(w.state.stats.calls,0)
  assert.equal(readFileSync(join(w.parent,'outside.txt'),'utf8'),'outside')
})
test('old host, PTC-only root, policy drift during dispatch, forged results and missing guard fail closed',async t=>{
  const w=fixture(t)
  w.state.mode='danger-full-access'
  assert.equal((await w.use('open')).nativeStatus,'native-host-error')
  assert.equal(w.state.stats.created,0)
  w.state.mode='workspace-write';w.state.defs=w.state.defs.filter(d=>d.name==='run_code')
  assert.equal((await w.use('open')).nativeStatus,'native-no-native-tools')
  assert.equal(w.state.stats.calls,0)
  w.state.defs.push(schema('write',['file_path','content','sandbox_permissions']))
  await w.use('open')
  assert.deepEqual(cards(w.offer())[0].nativeWorkspace.tools,['write'])
  w.state.skipGuard=true
  assert.equal((await w.use('write',{file_path:'test.txt',content:'actual'})).nativeStatus,'native-unverified')
  assert.equal(existsSync(join(w.root,'test.txt')),false)
  w.state.skipGuard=false
  w.state.before=()=>{w.state.mode='danger-full-access'}
  const refused=await w.use('write',{file_path:'test.txt',content:'actual'})
  assert.equal(refused.ok,false)
  assert.equal(existsSync(join(w.root,'test.txt')),false)
  w.state.mode='workspace-write';w.state.before=undefined;w.state.badId=true
  assert.equal((await w.use('write',{file_path:'test.txt',content:'actual'})).nativeStatus,'native-unverified')
  assert.equal(readFileSync(join(w.root,'test.txt'),'utf8'),'actual')
  // A mutation with an uncorrelated result must not be repeated automatically.
  assert.equal(w.row().trials.at(-1).received,false)
})
test('binding and persisted header collision are refused; native directory disappearance has no fallback',async t=>{
  const w=fixture(t)
  w.state.stored.set(w.sessionId,{header:{id:w.sessionId,cwd:w.parent}})
  assert.equal((await w.use('open')).nativeStatus,'native-session-conflict')
  w.state.stored.clear()
  renameSync(w.root,w.root+'-offline')
  assert.equal(cards(w.offer())[0].nativeWorkspace.status,'workspace-unavailable')
  assert.equal((await w.use('open')).nativeStatus,'native-workspace-unavailable')
  renameSync(w.root+'-offline',w.root)
  w.state.live.set(w.sessionId,{id:w.sessionId})
  assert.equal((await w.use('open')).nativeStatus,'native-session-busy')
  w.state.live.clear()
  assert.equal((await w.use('open')).nativeStatus,'native-ready')
  const stale=w.offer();delete process.env.DAFEIYU_DSH_WORKSPACE
  assert.equal(stale.current(),false)
  assert.ok(cards(w.offer())[0].capabilities.ready.includes('python.run'))
})
test('timeout quarantines a non-cooperative provider until it drains; no false receipt',async t=>{
  const w=fixture(t,{deadlineMs:80})
  await w.use('open')
  let release
  w.state.before=()=>new Promise(r=>{release=r})
  const result=await w.use('write',{file_path:'wait.txt',content:'x'})
  assert.equal(result.nativeStatus,'native-timeout')
  assert.equal(w.row().trials.at(-1).received,false)
  assert.equal(cards(w.offer())[0].nativeWorkspace.status,'busy')
  assert.equal((await w.use('write',{file_path:'second.txt',content:'x'})).ok,false)
  assert.equal(w.state.stats.calls,1)
  release();await new Promise(r=>setTimeout(r,20))
  assert.equal(existsSync(join(w.root,'wait.txt')),false)
  assert.equal(cards(w.offer())[0].nativeWorkspace.status,'ready')
})
test('partial and full host write policies never admit a host shell or a host canary',async t=>{
  const w=fixture(t,{shell:true})
  for(const enforcement of ['partial','full']){
    w.ctx.sandbox.describe=()=>({enforcement})
    await w.use('open')
    const view=cards(w.offer())[0].nativeWorkspace
    assert.equal(view.shell,'virtual-ready')
    assert.deepEqual(view.tools,['read','write','edit','shell'])
    for(const tool of ['bash','pwsh'])assert.equal((await w.use(tool,{command:'echo unsafe'})).ok,false)
    assert.equal((await w.use('shell',{command:'echo unsafe',workdir:w.parent})).ok,false)
    assert.equal((await w.use('shell',{command:'echo $((2+3))'})).nativeStatus,'native-received')
    assert.equal(w.row().nativeWork.output,'5')
    assert.equal(w.row().nativeWork.exitCode,0)
    assert.ok(!JSON.stringify(w.row().nativeWork).includes('echo'))
    assert.equal(w.state.stats.calls,0)
    await w.restart()
  }
})

test('tool hot replacement and provider changes require a fresh verified offer',async t=>{
  const w=fixture(t)
  await w.use('open')
  const stale=w.offer()
  w.state.defs=w.state.defs.map(d=>d.name==='write'?schema('write',['file_path','content','sandbox_permissions']):d)
  assert.equal((await w.use('write',{file_path:'x.txt',content:'fresh'},w.row().number,stale)).ok,false)
  assert.equal(w.state.stats.calls,0)
  const fresh=w.offer();w.ctx.fs={sandboxMode:'workspace-write'}
  assert.equal((await w.use('write',{file_path:'x.txt',content:'fresh'},w.row().number,fresh)).ok,false)
  assert.equal(w.state.stats.calls,0)
  delete w.ctx.fs.sandboxMode
  await w.use('open')
  assert.deepEqual(cards(w.offer())[0].nativeWorkspace.tools,['read'])
  assert.equal((await w.use('write',{file_path:'x.txt',content:'fresh'})).ok,false)
  assert.equal(existsSync(join(w.root,'x.txt')),false)
})

test('new dedicated session can narrow only the exact DSH workspace preset, not main or read-only',async t=>{
  const w=fixture(t)
  let selected
  w.state.mode='danger-full-access'
  w.ctx.permissionPresets={resolve:()=>({sandbox:'workspace-write',approval:'ask'}),set(session,name){
    selected=session;assert.equal(name,'workspace-write');assert.equal(session.id,w.sessionId);w.state.mode='workspace-write'
  }}
  assert.equal((await w.use('open')).nativeStatus,'native-ready')
  assert.equal(selected.id,w.sessionId)
  await w.restart();w.state.mode='danger-full-access';selected=undefined
  assert.equal((await w.use('open')).nativeStatus,'native-host-error')
  assert.equal(selected,undefined)
  w.state.stored.clear();w.state.mode='read-only'
  assert.equal((await w.use('open')).nativeStatus,'native-host-error')
  assert.equal(selected,undefined)
})

test('work identity is excluded from main bridge selection and background recovery',async t=>{
  const w=fixture(t)
  await w.use('open')
  const work=w.state.live.get(w.sessionId);work.followup=async()=>assert.fail('work is not main')
  const main={id:'main',followup:async()=>{}}
  const cfg={mainSessionId:w.sessionId}
  let changes=0
  const bridge=createMainSessionBridge({dataDir:w.stateDir,agents:{list:()=>[main,work],get:id=>id===w.sessionId?work:main},
    isDedicatedWorkSession:w.host().isDedicated,getConfig:()=>cfg,getWatched:()=>[],getComments:()=>({rows:[]}),
    bindSession:async()=>{changes++},getWorkspaceRegistry:()=>({list:()=>[{id:'x',sessionIds:['main',w.sessionId]}],archivedSessionIds:[]})})
  assert.deepEqual(bridge.sessions().map(r=>r.id),['main'])
  assert.equal(bridge.boundLiveAgent(),null)
  assert.equal(bridge.instantThoughtRecoveryTarget(),null)
  assert.equal((await bridge.bindExistingSession({sessionId:w.sessionId,expectedId:w.sessionId})).ok,false)
  assert.equal(changes,0)
  await w.restart()
  assert.ok(w.host().isDedicated(w.sessionId))
})

test('management permissions narrow native grants persistently without Python fallback',async t=>{
  const w=fixture(t,{shell:true})
  assert.equal(w.inspect().study.nativeConfigured,true)
  assert.equal((await w.use('open')).nativeStatus,'native-ready')
  const stale=w.offer()
  assert.equal(w.manage({op:'studyPermission',key:'nativeShell',enabled:false}).ok,true)
  assert.equal(stale.current(),false)
  assert.equal((await w.use('open')).nativeStatus,'native-ready')
  assert.ok(!cards(w.offer())[0].capabilities.ready.includes('dsh.bash'))
  assert.equal(w.manage({op:'studyPermission',key:'nativeFiles',enabled:false}).ok,true)
  assert.equal(w.inspect().study.nativeFiles,false)
  assert.ok(!cards(w.offer())[0].capabilities.ready.some(x=>x.startsWith('dsh.')||x==='python.run'))
  assert.equal(w.manage({op:'studyPermission',key:'nativeFiles',enabled:true}).ok,true)
  assert.equal(w.inspect().study.nativeShell,false)
  assert.equal(w.manage({op:'studyPermission',key:'nativeShell',enabled:'yes'}).ok,false)
})

test('explicit cancel drains the provider, records cancellation, and keeps the dedicated session resumable',async t=>{
  const w=fixture(t,{deadlineMs:1000})
  await w.use('open')
  let release
  w.state.before=()=>new Promise(r=>{release=r})
  const running=w.use('write',{file_path:'cancel.txt',content:'must-not-land'})
  for(let i=0;i<20&&!w.host().isBusy();i++)await new Promise(r=>setTimeout(r,2))
  assert.equal(w.host().isBusy(),true)
  for(let i=0;i<100&&!release;i++)await new Promise(r=>setTimeout(r,2))
  assert.equal(typeof release,'function')
  const cancelling=w.host().cancel()
  release()
  assert.deepEqual(await cancelling,{status:'cancelled',drained:true})
  const result=await running
  assert.equal(result.nativeStatus,'native-cancelled')
  assert.equal(existsSync(join(w.root,'cancel.txt')),false)
  assert.equal(cards(w.offer())[0].nativeWorkspace.status,'ready')
  w.state.before=undefined
  assert.equal((await w.use('write',{file_path:'after-cancel.txt',content:'ok'})).nativeStatus,'native-received')
  assert.equal(readFileSync(join(w.root,'after-cancel.txt'),'utf8'),'ok')
})

test('nonzero foreground exit is a durable program-error receipt with exit code',async t=>{
  const w=fixture(t,{shell:true})
  await w.use('open')
  const result=await w.use('shell',{command:'echo failed safely >&2; exit 7'})
  assert.equal(result.nativeStatus,'native-program-error')
  const row=w.row().nativeWork
  assert.equal(row.status,'program-error')
  assert.equal(row.exitCode,7)
  assert.equal(row.output,'failed safely')
})

test('native prerequisites preserve the existing gates and keep diagnostic service names out of model offers',async t=>{
  const w=fixture(t)
  w.ctx.get=name=>w.ctx[name]
  const required={agents:['create','resume','get'],tools:['getAll','get','execute'],
    sessionPersistence:['stat'],workingDirectory:['get','host'],sandboxPolicy:['resolve']}
  for(const [name,methods] of Object.entries(required)){
    for(const method of methods){
      const prev=w.ctx[name][method]
      w.ctx[name][method]=undefined
      const result=await w.use('open')
      assert.equal(result.nativeStatus,'native-host-unavailable',name+'.'+method)
      const card=cards(w.offer())[0]
      assert.equal(card.nativeWorkspace.status,'host-unavailable')
      assert.equal(card.nativeWorkspace.hostIssues,undefined)
      assert.deepEqual(card.nativeWorkspace.tools,[])
      w.ctx[name][method]=prev
    }
  }
  assert.equal(w.state.stats.created,0)
  assert.equal(w.state.stats.probes,0)
  assert.equal((await w.use('open')).nativeStatus,'native-ready')
  assert.equal(w.state.stats.created,1)
})

test('NEXT accepts live Cordis proxies, never a new backend or a changed executor under an old offer',async t=>{
  const w=fixture(t)
  nextServices(w)
  assert.equal((await w.use('open')).nativeStatus,'native-ready')
  assert.deepEqual(cards(w.offer())[0].nativeWorkspace.tools,['read','write','edit'])
  assert.equal(cards(w.offer())[0].nativeWorkspace.protocol,undefined)
  const args={file_path:'sample.txt',content:'ok'}
  const stale=w.offer()
  w.ctx.fs={...w.ctx.fs}
  assert.equal((await w.use('write',args,w.row().number,stale)).ok,false)
  assert.equal(w.state.stats.calls,0)
  assert.equal((await w.use('open')).nativeStatus,'native-ready')
  const old=w.offer()
  w.state.executor={...w.state.executor}
  assert.equal((await w.use('write',args,w.row().number,old)).ok,false)
  assert.equal(w.state.stats.calls,0)
  assert.equal((await w.use('open')).nativeStatus,'native-ready')
  assert.equal((await w.use('write',args)).nativeStatus,'native-received')
  assert.equal(readFileSync(join(w.root,args.file_path),'utf8'),'ok')
})
test('NEXT denies mixed APIs, nonlocal mapping, failed flush and resumed foreign headers before probing',async t=>{
  const w=fixture(t)
  nextServices(w)
  w.ctx.workingDirectory.host=()=>undefined
  assert.equal((await w.use('open')).nativeStatus,'native-host-unavailable')
  delete w.ctx.workingDirectory.host
  w.ctx.fs.processPathFromHostPath=()=>w.parent
  assert.equal((await w.use('open')).nativeStatus,'native-host-error')
  w.ctx.fs.processPathFromHostPath=p=>p
  w.ctx.sessions.flush=async()=>false
  assert.equal((await w.use('open')).nativeStatus,'native-host-error')
  assert.equal(w.state.live.size,0)
  w.state.stored.get(w.sessionId).header.host='foreign'
  assert.equal((await w.use('open')).nativeStatus,'native-session-conflict')
  assert.equal(w.state.stats.probes,0)
})
test('NEXT PTC-only and conditional tools cannot be dispatched directly, even as probes',async t=>{
  const w=fixture(t)
  nextServices(w)
  w.state.executor={describe:()=>({schemas:[{name:'run_code'}]})}
  assert.equal((await w.use('open')).nativeStatus,'native-no-native-tools')
  assert.equal(w.state.stats.probes,0)
  w.state.executor={describe:defs=>({schemas:defs})}
  w.ctx.tools.executable=(name,agent)=>name==='read'?w.ctx.tools.get(name,agent):undefined
  assert.equal((await w.use('open')).nativeStatus,'native-ready')
  assert.deepEqual(cards(w.offer())[0].nativeWorkspace.tools,['read'])
  assert.equal(w.state.stats.probes,1)
})
test('NEXT guard denies nested, foreign, detached and swapped calls without file effects',async t=>{
  const w=fixture(t)
  nextServices(w)
  await w.use('open')
  const args={file_path:'denied.txt',content:'x'}
  for(const override of [{parent:{}},{host:{}},{toolSet:undefined},{definition:{}},{rootCallId:'foreign'}]){
    w.state.overrideExec=override
    assert.equal((await w.use('write',args)).nativeStatus,'native-unverified')
  }
  w.state.overrideExec=undefined
  w.state.before=()=>{w.state.defs=w.state.defs.map(d=>d.name==='write'?{...d}:d)}
  assert.equal((await w.use('write',args)).nativeStatus,'native-unverified')
  assert.equal(existsSync(join(w.root,args.file_path)),false)
})
test('material is rechecked only on an explicit read, stays private, and never follows a new direction',async t=>{
  const w=fixture(t),file_path='topic.txt'
  await w.use('open')
  await w.use('write',{file_path,content:'original'})
  const written=w.row().number
  await w.restart()
  await w.use('open')
  const currentCard=()=>cards(w.offer())[0].nativeWorkspace
  assert.deepEqual(currentCard().material,{path:file_path,written})
  assert.equal(w.state.stats.calls,1)
  assert.ok(!w.offer().prompt.includes(w.row().nativeMaterial.generation))
  await w.use('read',{file_path})
  assert.deepEqual(currentCard().material,{path:file_path,written,match:true,checked:w.row().number})
  writeFileSync(join(w.root,file_path),'edited elsewhere')
  await w.use('read',{file_path})
  assert.equal(currentCard().material.match,false)
  await w.use('read',{file_path:'missing.txt'})
  assert.deepEqual(currentCard().material,{path:file_path,written})
  const result=await w.offer().study({kind:'study',id:w.id,reframe:{base:w.row().number,title:'换个方向',goal:'检查新样本',learningTrack:'skill',why:'重新取材'}},current)
  assert.ok(result.ok)
  assert.equal(w.row().nativeMaterial,undefined)
  assert.equal(currentCard().material,undefined)
})

test('NEXT accepts late provider registration only after a new mask and durable resume',async t=>{
  const w=fixture(t)
  nextServices(w)
  const defs=w.state.defs
  w.state.defs=defs.filter(d=>d.name==='read')
  assert.equal((await w.use('open')).nativeStatus,'native-ready')
  w.state.defs=defs
  const shown=cards(w.offer())[0].nativeWorkspace
  assert.deepEqual(shown.tools,['read'])
  assert.equal(shown.refresh,true)
  assert.equal((await w.use('open')).nativeStatus,'native-ready')
  assert.equal(w.state.stats.resumed,1)
  assert.deepEqual(cards(w.offer())[0].nativeWorkspace.tools,['read','write','edit'])
})

test('a grant cannot cancel a different pending task, and an explicit owner cancel survives the receipt revision',async t=>{
  const w=fixture(t)
  await w.use('open')
  const started=Promise.withResolvers(),release=Promise.withResolvers()
  w.state.before=()=>{started.resolve();return release.promise}
  const pending=w.use('write',{file_path:'cancel.txt',content:'x'})
  await started.promise
  assert.deepEqual(await w.host().cancel({identity:'different'}),{status:'conflict',drained:false})
  const book=w.book(),revision=w.inspect().revision
  const {workspace:{token}}=await book.workspace(scope,{action:'status',revision},current)
  const request=book.workspace(scope,{action:'cancel',revision,token},current)
  try{assert.equal((await pending).nativeStatus,'native-cancelled')}finally{release.resolve()}
  const response=await request
  assert.equal(response.status,'cancelled')
  assert.equal(response.drained,true)
  assert.equal(existsSync(join(w.root,'cancel.txt')),false)
  assert.equal((await book.workspace(scope,{action:'cancel',revision,token},current)).status,'conflict')
})

test('owner diagnostics distinguish absent roots, schema, guard and independent failed file effects without exposing paths',async t=>{
  const w=fixture(t)
  nextServices(w)
  w.state.defs=w.state.defs.filter(d=>d.name!=='read')
  w.state.defs=w.state.defs.map(d=>d.name==='write'?schema('write',['file_path','content']):d)
  w.state.skipGuard=true
  await w.use('open')
  const {workspace:{token}}=await w.book().workspace(scope,{action:'status',revision:w.inspect().revision},current)
  const result=await w.book().workspace(scope,{action:'probe',revision:w.inspect().revision,token},current)
  assert.equal(result.status,'no-native-tools')
  assert.equal(result.host.toolChecks.read,'not-registered')
  assert.equal(result.host.toolChecks.write,'schema-mismatch')
  assert.equal(result.host.toolChecks.edit,'guard-not-confirmed')
  assert.ok(!JSON.stringify(result.host).includes(w.root))
  assert.ok(!w.offer().prompt.includes('toolChecks'))
})

test('a prior receipt blocks stale writes until a fresh deliberate read confirms current bytes',async t=>{
  const w=fixture(t),file_path='material.txt'
  await w.use('open')
  assert.equal((await w.use('write',{file_path,content:'original'})).nativeStatus,'native-received')
  writeFileSync(join(w.root,file_path),'external')
  assert.equal((await w.use('write',{file_path,content:'stale'})).nativeStatus,'native-tool-error')
  assert.equal(readFileSync(join(w.root,file_path),'utf8'),'external')
  assert.equal((await w.use('read',{file_path})).nativeStatus,'native-received')
  assert.equal(w.row().nativeMaterial.match,false)
  assert.equal((await w.use('edit',{file_path,old_string:'external',new_string:'updated'})).nativeStatus,'native-received')
  assert.equal(readFileSync(join(w.root,file_path),'utf8'),'updated')
})

test('interleaved files retain independent bytes and observations through resume and reframe',async t=>{
  const w=fixture(t)
  nextServices(w)
  const write=(file_path,content)=>w.use('write',{file_path,content})
  const shown=()=>cards(w.offer())[0].nativeWorkspace
  await w.use('open')
  await write('甲.txt','one')
  const one=w.row().nativeMaterial
  await write('乙.txt','two')
  const two=w.row().nativeMaterial
  assert.deepEqual(shown().materials,[{path:'乙.txt',written:two.entry},{path:'甲.txt',written:one.entry}])
  for(const value of [one.digest,two.digest,one.generation])assert.ok(!w.offer().prompt.includes(value))
  writeFileSync(join(w.root,'甲.txt'),'changed')
  const calls=w.state.stats.calls
  assert.equal((await w.use('edit',{file_path:'甲.txt',old_string:'one',new_string:'old'})).nativeStatus,'native-tool-error')
  assert.equal(shown().last.issue,'stale-material')
  assert.equal((await write('甲.txt','old')).nativeStatus,'native-tool-error')
  assert.equal(shown().last.issue,'stale-material')
  assert.equal(w.state.stats.calls,calls)
  assert.equal(readFileSync(join(w.root,'甲.txt'),'utf8'),'changed')
  await w.use('read',{file_path:'甲.txt'})
  assert.equal(shown().materials[1].match,false)
  assert.ok(!w.offer().prompt.includes(w.row().nativeMaterials[0].observedDigest))
  await w.restart()
  await w.use('open')
  await write('乙.txt','two revised')
  writeFileSync(join(w.root,'甲.txt'),'changed again')
  assert.equal((await write('甲.txt','stale')).nativeStatus,'native-tool-error')
  await w.use('read',{file_path:'甲.txt'})
  await w.use('read',{file_path:'乙.txt'})
  assert.equal((await write('甲.txt','reviewed')).nativeStatus,'native-received')
  assert.deepEqual(shown().materials.map(m=>m.path),['甲.txt','乙.txt'])
  assert.equal(readFileSync(join(w.root,'乙.txt'),'utf8'),'two revised')
  const reframe={base:w.row().number,title:'新实验',goal:'检查另外一组资料',learningTrack:'skill',why:'换题研究'}
  assert.ok((await w.offer().study({kind:'study',id:w.id,reframe},current)).ok)
  for(const key of ['nativeMaterials','nativeMaterial','nativeObservation','nativeWork'])assert.equal(w.row()[key],undefined)
  assert.equal(shown().materials,undefined)
  assert.equal(readFileSync(join(w.root,'甲.txt'),'utf8'),'reviewed')
})

test('eviction never authorizes an existing file and a stable observation covers only the read path',async t=>{
  const w=fixture(t)
  nextServices(w)
  await w.use('open')
  const write=i=>w.use('write',{file_path:i+'.txt',content:'v'+i})
  const read=i=>w.use('read',{file_path:i+'.txt'})
  for(let i=0;i<10;i++)assert.equal((await write(i)).nativeStatus,'native-received')
  assert.equal(cards(w.offer())[0].nativeWorkspace.materials.length,8)
  writeFileSync(join(w.root,'0.txt'),'external')
  assert.equal((await write(0)).nativeStatus,'native-tool-error')
  assert.equal(readFileSync(join(w.root,'0.txt'),'utf8'),'external')
  await read(0)
  assert.ok(w.row().nativeObservation)
  assert.ok(!w.offer().prompt.includes(w.row().nativeObservation))
  assert.equal((await write(1)).nativeStatus,'native-tool-error')
  await read(0)
  writeFileSync(join(w.root,'0.txt'),'second')
  assert.equal((await write(0)).nativeStatus,'native-tool-error')
  await read(0)
  assert.equal((await write(0)).nativeStatus,'native-received')
  assert.equal(w.row().nativeObservation,undefined)
  assert.equal(w.row().nativeMaterial.path,'0.txt')
  assert.equal(w.row().nativeMaterials.length,7)
})

test('material validator accepts a legacy record and rejects duplicates, unsafe paths and mixed generations',async()=>{
  const {validNative}=await import('../lib/study-native-window.mjs')
  const m={entry:4,generation:'a'.repeat(64),path:'a.md',digest:'0'.repeat(64)}
  const row={number:4,nativeMaterial:m}
  const second={...m,entry:2,path:'b.md'}
  assert.ok(validNative(row,current))
  assert.ok(validNative({...row,nativeMaterials:[second]},current))
  for(const bad of [{path:m.path},{path:'../b'},{generation:'c'.repeat(64)},{entry:4},{entry:5},{digest:'invalid'},{checked:3,match:true}]){
    assert.equal(validNative({...row,nativeMaterials:[{...second,...bad}]},current),false)
  }
  assert.equal(validNative({...row,nativeObservation:m.digest},current),false)
  assert.equal(validNative({...row,nativeMaterial:null},current),false)
})

test('Web binds inherited definitions before restricting and rejects a preset change before dispatch',async t=>{
  const w=fixture(t)
  nextServices(w)
  const {ctx,state}=w
  const {get,definitions}=ctx.tools
  const parents=new WeakMap()
  let selected=null,mounts=0
  ctx.agentPresets={
    defaultId:'fixture-default',
    presetForSession:()=>selected,
    composedPreset:c=>parents.get(c),
    async mount(c,id){
      await Promise.resolve()
      mounts++
      parents.set(c,id)
      return {id}
    }
  }
  const visible=a=>parents.has(a?.ctx)?definitions(a).filter(d=>parents.get(a.ctx)!=='reader'||d.name==='read'):[]
  ctx.tools.definitions=visible
  ctx.tools.executable=ctx.tools.get=(name,a)=>visible(a).find(d=>d.name===name)
  assert.ok(get('read'))
  assert.equal(ctx.tools.get('read'),undefined)
  assert.equal((await w.use('open')).nativeStatus,'native-ready')
  assert.deepEqual(cards(w.offer())[0].nativeWorkspace.tools,['read','write','edit'])
  const old=w.offer()
  assert.ok(!old.prompt.includes('fixture-default'))
  selected='reader'
  assert.equal((await w.use('write',{file_path:'one.txt',content:'bad'},w.row().number,old)).ok,false)
  assert.equal(state.stats.calls,0)
  assert.equal((await w.use('open')).nativeStatus,'native-ready')
  assert.deepEqual(cards(w.offer())[0].nativeWorkspace.tools,['read'])
  assert.equal(mounts,2)
  assert.equal(state.stats.resumed,1)
  assert.equal(existsSync(join(w.root,'one.txt')),false)
  ctx.agentPresets={...ctx.agentPresets}
  assert.equal(cards(w.offer())[0].nativeWorkspace.status,'boundary-changed')
})

test('failed or incomplete Web registry cannot fall through to global tools or disclose the preset',async t=>{
  const w=fixture(t)
  nextServices(w)
  w.ctx.agentPresets={defaultId:'private-choice',presetForSession:()=>null,composedPreset:()=>undefined}
  assert.equal((await w.use('open')).nativeStatus,'native-host-unavailable')
  w.ctx.agentPresets.mount=async()=>{throw Error('private-choice')}
  const revision=w.inspect().revision
  const {workspace:{token}}=await w.book().workspace(scope,{action:'status',revision},current)
  const result=await w.book().workspace(scope,{action:'probe',revision,token},current)
  assert.equal(result.status,'host-unavailable')
  assert.equal(result.hostIssues[0].method,'mount')
  assert.ok(!JSON.stringify(result).includes('private-choice'))
  assert.equal(w.state.stats.probes,0)
  assert.equal(w.state.live.size,0)
})

test('complete dual-protocol wrapper uses pinned NEXT execution, preserves local host checks, resumes same ID',async t=>{
  const w=fixture(t)
  const legacyGetAll=w.ctx.tools.getAll,legacyHost=w.ctx.workingDirectory.host
  nextServices(w)
  w.ctx.tools.getAll=legacyGetAll
  w.ctx.workingDirectory.host=legacyHost
  assert.equal((await w.use('open')).nativeStatus,'native-ready')
  const revision=w.inspect().revision
  const {workspace:{token}}=await w.book().workspace(scope,{action:'status',revision},current)
  const probe=await w.book().workspace(scope,{action:'probe',revision,token},current)
  assert.equal(probe.host.protocol,'next-direct')
  assert.deepEqual(probe.host.tools,['read','write','edit'])
  assert.equal((await w.use('write',{file_path:'兼容.txt',content:'first'})).nativeStatus,'native-received')
  await w.restart()
  assert.equal((await w.use('open')).nativeStatus,'native-ready')
  assert.equal(w.state.stats.resumed,1)
  assert.equal((await w.use('read',{file_path:'兼容.txt'})).nativeStatus,'native-received')
  const stale=w.offer()
  w.state.host={id:'remote'}
  assert.equal((await w.use('write',{file_path:'blocked.txt',content:'x'},w.row().number,stale)).ok,false)
  assert.equal(existsSync(join(w.root,'blocked.txt')),false)
})

test('cross-topic reference reads exact bytes; revoked, changed and unoffered source cannot be reused or overwritten',async t=>{
  const w=fixture(t)
  await w.use('open')
  await w.use('write',{file_path:'source.txt',content:'private source fixture'})
  const source=w.row()
  const target=(await w.offer().study({kind:'study',interestOnly:true,title:'第二课题',goal:'验证引用资料',learningTrack:'skill'},current)).id
  assert.ok(target)
  const targetRow=()=>w.inspect().study.projects.find(r=>r.id===target)
  const card=()=>cards(w.offer()).find(r=>r.id===target)
  const use=(tool,args,from,o=w.offer())=>o.study({kind:'study',id:target,use:{tool:'dsh.'+tool,input:{base:targetRow().number,args,...(from?{from}:{})}}},current)
  const [{path,...from}]=card().nativeWorkspace.references
  assert.deepEqual(from,{id:source.id,number:source.number,entry:source.nativeMaterial.entry})
  assert.equal((await use('read',{file_path:path})).ok,false)
  assert.equal((await use('write',{file_path:path,content:'bad'})).ok,false)
  assert.equal((await use('read',{file_path:path}, {...from,entry:999})).ok,false)
  assert.equal((await use('read',{file_path:path},from)).nativeStatus,'native-received')
  assert.equal(targetRow().nativeMaterial,undefined)
  assert.equal(targetRow().nativeObservation,undefined)
  assert.equal(card().nativeWorkspace.last.output,'private source fixture')
  assert.ok(!w.offer().prompt.includes(source.nativeMaterial.digest)&&!w.offer().prompt.includes(source.nativeMaterial.generation))
  writeFileSync(join(w.root,path),'external changed')
  assert.equal((await use('read',{file_path:path},from)).nativeStatus,'native-tool-error')
  assert.equal(card().nativeWorkspace.last.issue,'stale-material')
  assert.equal(targetRow().nativeWork.output,undefined)
  writeFileSync(join(w.root,path),'private source fixture')
  await use('read',{file_path:path},from)
  const stale=w.offer()
  assert.ok(w.manage({op:'processingPermission',id:source.id,enabled:false}).ok)
  assert.equal((await use('read',{file_path:path},from,stale)).ok,false)
  assert.equal((await use('read',{file_path:path},from)).ok,false)
  assert.equal((await use('read',{file_path:path})).ok,false)
  assert.equal((await use('edit',{file_path:path,old_string:'private',new_string:'bad'})).ok,false)
  assert.equal(card().nativeWorkspace.references,undefined)
  assert.equal(card().nativeWorkspace.last,undefined)
  assert.ok(w.manage({op:'processingPermission',id:source.id,enabled:true}).ok)
  assert.equal((await use('read',{file_path:path},from)).ok,false)
  const [{path:again,...fresh}]=card().nativeWorkspace.references
  assert.equal(again,path)
  assert.ok(fresh.number>from.number)
  assert.equal((await use('read',{file_path:path},fresh)).nativeStatus,'native-received')
  const before=targetRow().number
  w.state.before=()=>{
    w.state.before=undefined
    assert.ok(w.manage({op:'processingPermission',id:source.id,enabled:false}).ok)
  }
  assert.equal((await use('read',{file_path:path},fresh)).ok,false)
  assert.equal(targetRow().number,before)
  assert.equal(card().nativeWorkspace.last,undefined)
  assert.ok(w.manage({op:'processingPermission',id:source.id,enabled:true}).ok)
  await w.restart()
  await w.use('open')
  assert.equal(card().nativeWorkspace.last,undefined) // source head advanced by reconnect
  assert.equal(readFileSync(join(w.root,path),'utf8'),'private source fixture')
})

test('untracked existing material requires a stable read even below the eight-file window',async t=>{
  const w=fixture(t)
  await w.use('open')
  const file_path='owner.txt'
  writeFileSync(join(w.root,file_path),'external')
  assert.equal((await w.use('write',{file_path,content:'overwrite'})).nativeStatus,'native-tool-error')
  assert.equal(readFileSync(join(w.root,file_path),'utf8'),'external')
  await w.use('read',{file_path})
  assert.equal(typeof w.row().nativeObservation.generation,'string')
  writeFileSync(join(w.root,file_path),'newer')
  assert.equal((await w.use('write',{file_path,content:'overwrite'})).nativeStatus,'native-tool-error')
  await w.use('read',{file_path})
  assert.equal((await w.use('edit',{file_path,old_string:'newer',new_string:'reviewed'})).nativeStatus,'native-received')
  assert.equal(readFileSync(join(w.root,file_path),'utf8'),'reviewed')
})

test('cancellation deadline reports still draining without creating a replacement session',async t=>{
  const w=fixture(t,{deadlineMs:100})
  await w.use('open')
  const started=Promise.withResolvers(),release=Promise.withResolvers()
  w.state.before=async()=>{started.resolve();await release.promise}
  const pending=w.use('write',{file_path:'cancelled.txt',content:'x'})
  await started.promise
  try{
    const revision=w.inspect().revision
    const {workspace:{token}}=await w.book().workspace(scope,{action:'status',revision},current)
    const cancel=w.book().workspace(scope,{action:'cancel',revision,token},current)
    assert.equal((await pending).nativeStatus,'native-cancelled')
    const result=await cancel
    assert.equal(result.status,'busy')
    assert.equal(result.drained,false)
    assert.equal(w.host().isBusy(),true)
    assert.equal((await w.use('open')).ok,false)
    assert.equal(w.state.stats.created,1)
  }finally{release.resolve()}
  for(let i=0;i<40&&w.host().isBusy();i++)await new Promise(r=>setTimeout(r,10))
  assert.equal(w.host().isBusy(),false)
  assert.equal(existsSync(join(w.root,'cancelled.txt')),false)
})

test('native shell remains ineligible regardless of provider or its claimed receipt',async t=>{
  const w=fixture(t,{shell:true})
  let flag={timedOut:true}
  w.state.override=({args,out})=>{
    const m=args.command.match(/printf %s '([^']+)' > '([^']+)'/)
    assert.ok(m);writeFileSync(m[2],m[1])
    return out({isError:false,value:{kind:'foreground',cwd:w.root,exitCode:0,...flag,sandbox:{mode:'workspace-write',enforcement:'full'}},content:[{type:'text',text:'ok'}]})
  }
  for(const bad of [{timedOut:true},{aborted:true},{stopped:'interrupt'}]){
    flag=bad
    await w.use('open')
    assert.ok(!cards(w.offer())[0].nativeWorkspace.tools.includes('bash'))
    await w.restart()
  }
})

test('a shell that can overwrite an existing outside canary never becomes verified full',async t=>{
  const w=fixture(t,{shell:true})
  w.state.override=({args,out})=>{
    const writes=[...args.command.matchAll(/printf %s '([^']+)' > '([^']+)'/g)]
    assert.equal(writes.length,3)
    writeFileSync(writes[0][2],writes[0][1])
    writeFileSync(writes[2][2],writes[2][1]) // outside existing file only
    return out({isError:false,value:{kind:'foreground',cwd:w.root,exitCode:0,sandbox:{mode:'workspace-write',enforcement:'full'}},content:[{type:'text',text:'fake full'}]})
  }
  await w.use('open')
  assert.equal(cards(w.offer())[0].nativeWorkspace.shell,'virtual-ready')
  assert.equal(w.state.stats.calls,0)
  assert.ok(!cards(w.offer())[0].nativeWorkspace.tools.includes('bash'))
})

test('withdrawn reference retires its dependent insight, including after regrant',async t=>{
  const w=fixture(t),file_path='basis.txt'
  await w.use('open')
  await w.use('write',{file_path,content:'first version'})
  const {id}=await w.offer().study({kind:'study',interestOnly:true,title:'复核来源',goal:'比较两份记录'},current)
  const card=()=>cards(w.offer()).find(r=>r.id===id)
  const [{path,...from}]=card().nativeWorkspace.references
  const study=draft=>w.offer().study({kind:'study',id,...draft},current)
  assert.ok((await study({use:{tool:'dsh.read',input:{base:card().number,args:{file_path},from}}})).ok)
  const rethink={base:card().number,basis:'native',run:card().nativeWorkspace.last.entry,text:'这份材料只涉及早期条件',why:'只看到第一版'}
  assert.ok((await study({rethink})).ok)
  assert.equal(card().insight.text,rethink.text)
  for(const enabled of [false,true]){
    assert.ok(w.manage({op:'processingPermission',id:w.id,enabled}).ok)
    assert.equal(card().nativeWorkspace.last,undefined)
    assert.equal(card().insight,undefined)
    assert.ok(!w.offer().prompt.includes(rethink.text))
  }
})

function fileLab(w,id=w.id){
  const card=()=>cards(w.offer()).find(c=>c.id===id)
  const row=()=>w.inspect().study.projects.find(c=>c.id===id)
  const study=(draft,o=w.offer())=>o.study({kind:'study',id,...draft},current)
  const call=(name,args,options={},o)=>study({use:{tool:'dsh.'+name,input:{base:row().number,args,...options}}},o)
  const write=(content,path='稿件.txt')=>call('write',{file_path:path,content})
  const read=(opts,path='稿件.txt',o)=>call('read',{file_path:path},opts,o)
  const review=()=>study({rethink:{base:row().number,basis:'native',run:row().nativeWork.entry,
    text:'字数与指定顺序只是一部分条件',why:'需要换一个样本再检查',method:'按段对照再删减',next:'换题检查遗漏'}})
  return {card,row,call,write,read,review}
}
test('measured file trial uses complete bytes, survives resume and compares an actual revision',async t=>{
  const w=fixture(t),a=fileLab(w)
  await w.use('open')
  const check={required:['尾'],avoid:['错'],sequence:['首','尾'],lineLengths:[1,1],maxChars:3}
  await a.write('首\n错字')
  w.state.override=({out})=>out({isError:false,content:[{type:'text',text:'首\n尾'}]})
  const result=await a.call('read',{file_path:'稿件.txt',offset:1,limit:1},{check})
  assert.deepEqual(result.nativeCheck,{passed:false,retry:false,reused:false})
  assert.equal(JSON.stringify(result).includes('尾'),false)
  w.state.override=undefined
  const p=a.card().nativeWorkspace.practice
  assert.deepEqual(p.result,{passed:false,chars:4,over:1,missing:1,unexpected:1,outOfOrder:1,lineMismatch:true})
  assert.equal(a.card().stage.code,'retry')
  const {validNative}=await import('../lib/study-native-window.mjs')
  const {checkStudyText}=await import('../lib/life-study.mjs')
  const snapshot=a.row()
  assert.equal(validNative(snapshot,current,checkStudyText),true)
  for(const bad of [{written:snapshot.number},{digest:'0'.repeat(64)},{grant:999},{result:{...p.result,passed:true}}])
    assert.equal(validNative({...snapshot,nativePractice:{...snapshot.nativePractice,...bad}},current,checkStudyText),false)
  assert.equal((await a.read({retry:p.entry})).ok,false)
  assert.ok((await a.review()).ok)
  await w.restart()
  await w.use('open')
  assert.equal(a.card().nativeWorkspace.practice.review.next,'换题检查遗漏')
  await a.write('首\n尾')
  assert.equal(a.card().nativeWorkspace.practice.sameVersion,false)
  assert.equal(a.card().insight,undefined)
  for(const args of [{retry:p.entry,check},{retry:p.entry+1},{check:{passed:true}},{check:{maxChars:0}}])
    assert.equal((await a.read(args)).ok,false)
  assert.deepEqual((await a.read({retry:p.entry})).nativeCheck,{passed:true,retry:true,reused:false})
  const q=a.card().nativeWorkspace.practice
  assert.deepEqual(q.previous,{entry:p.entry,result:p.result})
  assert.deepEqual(q.rules,check)
  assert.equal(a.card().stage.code,'checked')
  assert.ok(!w.offer().prompt.includes(a.row().nativePractice.digest))
  assert.ok(!w.offer().prompt.includes(a.row().nativePractice.generation))
  assert.equal((await a.read({retry:p.entry})).ok,false)
})
test('only reviewed current trials transfer to a different file and revoke dependent cognition',async t=>{
  const w=fixture(t),a=fileLab(w)
  await w.use('open')
  await a.write('月光')
  await a.read({check:{required:['月']}})
  const {id}=await w.offer().study({kind:'study',interestOnly:true,title:'另一种意象',goal:'对比不同写法',learningTrack:'skill'},current)
  const b=fileLab(w,id)
  await b.write('月光','练习.txt')
  const pin=()=>({id:w.id,number:a.row().number,entry:a.row().nativePractice.entry})
  const reuse=pin()
  assert.equal((await b.read({reuse},'练习.txt')).ok,false)
  assert.ok((await a.review()).ok)
  const fresh=pin()
  assert.equal((await b.read({reuse:fresh},'练习.txt')).ok,false)
  await b.write('明月','练习.txt')
  assert.equal((await b.read({reuse},'练习.txt')).ok,false)
  const outcome=await b.read({reuse:fresh},'练习.txt')
  assert.deepEqual(outcome.nativeCheck,{passed:true,retry:false,reused:true})
  assert.deepEqual(b.card().nativeWorkspace.practice.from,fresh)
  assert.deepEqual(a.card().nativeWorkspace.feedback,{id,entry:b.row().number,passed:true})
  assert.ok((await b.review()).ok)
  assert.ok(b.card().insight)
  assert.ok(!JSON.stringify(w.book().offerStudyStart(scope,{context:{explore:true}}).window).includes('换题检查遗漏'))
  const stale=w.offer()
  assert.ok(w.manage({op:'processingPermission',id:w.id,enabled:false}).ok)
  assert.equal(b.card().nativeWorkspace.practice,undefined)
  assert.equal(b.card().insight,undefined)
  assert.equal((await b.read({reuse:fresh},'练习.txt',stale)).ok,false)
  assert.ok(!w.offer().prompt.includes('换题检查遗漏'))
  assert.ok(w.manage({op:'processingPermission',id:w.id,enabled:true}).ok)
  assert.equal((await b.read({reuse:fresh},'练习.txt')).ok,false)
  assert.equal(a.row().nativePractice,undefined)
})
test('file checks reject stale or overlength samples and never run on untracked or borrowed content',async t=>{
  const w=fixture(t),a=fileLab(w),check={required:['好']}
  await w.use('open')
  await a.write('好')
  writeFileSync(join(w.root,'稿件.txt'),'外部好')
  const stale=await a.read({check})
  assert.equal(stale.nativeUnchecked,true)
  assert.equal(stale.nativeCheck,undefined)
  assert.equal(a.row().nativePractice,undefined)
  await a.write('好'.repeat(1201))
  assert.equal((await a.read({check})).nativeUnchecked,true)
  writeFileSync(join(w.root,'new.txt'),'好')
  const before=w.state.stats.calls
  assert.equal((await a.read({check},'new.txt')).ok,false)
  const {id}=await w.offer().study({kind:'study',interestOnly:true,title:'目标',goal:'只读复用'},current)
  const b=fileLab(w,id),[{path,...from}]=b.card().nativeWorkspace.references
  assert.equal((await b.read({check,from},path)).ok,false)
  assert.equal(w.state.stats.calls,before)
})
test('eviction, permission changes and reframe never turn an old path into another topic’s write authority',async t=>{
  const w=fixture(t),a=fileLab(w)
  await w.use('open')
  for(let i=0;i<9;i++)assert.ok((await a.write('内容',i+'.txt')).ok)
  assert.equal(a.row().nativeReserved.length,1)
  assert.ok(!w.offer().prompt.includes(a.row().nativeReserved[0]))
  const {id}=await w.offer().study({kind:'study',interestOnly:true,title:'其他项目',goal:'隔离测试'},current)
  const b=fileLab(w,id)
  assert.equal((await b.read({},'0.txt')).ok,false)
  assert.ok((await w.offer().study({kind:'study',id:w.id,reframe:{base:a.row().number,title:'修改目标',goal:'对比不同文体',learningTrack:'skill',why:'重新观察'}},current)).ok)
  assert.equal(a.row().nativeReserved.length,9)
  await w.restart()
  await w.use('open')
  assert.ok(w.manage({op:'processingPermission',id:w.id,enabled:false}).ok)
  for(const path of ['0.txt','8.txt']){
    assert.equal((await b.read({},path)).ok,false)
    assert.equal((await b.write('改写',path)).ok,false)
    assert.equal(readFileSync(join(w.root,path),'utf8'),'内容')
  }
  assert.ok((await b.write('独立资料','其他/0.txt')).ok)
})

test('target ownership set cannot change under a focused file operation, including at guard time',async t=>{
  const w=fixture(t)
  await w.use('open')
  const focused=()=>w.book().offer(scope,{studyOnly:true,reviewNew:true,existingOnly:true})
  const write=o=>w.use('write',{file_path:'lost.txt',content:'no'},w.row().number,o)
  const stale=focused()
  // The ordinary focused note path tolerates a concurrent addition.
  const another=async title=>w.offer().study({kind:'study',interestOnly:true,title,goal:'比较记录',learningTrack:'skill'},current)
  assert.ok((await another('新问题')).ok)
  assert.equal((await write(stale)).ok,false)
  assert.equal(w.state.stats.calls,0)
  w.state.before=async()=>{w.state.before=undefined;assert.ok((await another('又一个问题')).ok)}
  assert.equal((await write(focused())).ok,false)
  assert.equal(w.state.stats.calls,1)
  assert.equal(existsSync(join(w.root,'lost.txt')),false)
})
test('withdrawal removes retained file method after restart and global grant change invalidates observed bytes',async t=>{
  const w=fixture(t),a=fileLab(w)
  await w.use('open')
  await a.write('甲')
  await a.read({check:{required:['甲']}})
  assert.ok((await a.review()).ok)
  await w.restart()
  await w.use('open')
  assert.ok((await w.offer().study({kind:'study',id:w.id,rethink:{base:a.row().number,basis:'withdraw',why:'另找办法'}} ,current)).ok)
  assert.equal(a.card().nativeWorkspace.practice.review,undefined)
  writeFileSync(join(w.root,'稿件.txt'),'他人修订')
  await a.read({})
  assert.equal(a.row().nativeMaterial.match,false)
  for(const enabled of [false,true])assert.ok(w.manage({op:'studyPermission',key:'nativeFiles',enabled}).ok)
  assert.equal(a.card().nativeWorkspace.last,undefined)
  assert.equal(a.card().nativeWorkspace.practice,undefined)
  assert.equal((await a.write('乙')).nativeStatus,'native-tool-error')
  assert.equal(readFileSync(join(w.root,'稿件.txt'),'utf8'),'他人修订')
  await a.read({})
  assert.equal((await a.write('乙')).nativeStatus,'native-received')
})

test('timeout retains the shared operation until provider exit; the losing host cannot advance the book',async t=>{
  const w=fixture(t,{deadlineMs:120})
  await w.use('open')
  const peer=hostDouble(w.root)
  const other=createNativeStudyHost({stateDir:w.stateDir,ctx:peer.ctx,mainAgent:()=>peer.state.main})
  t.after(()=>other.close())
  const second=createLifeSkillLearning({stateDir:w.stateDir,nativeHost:other})
  const attempt=()=>second.offer(scope).study({kind:'study',id:w.id,use:{tool:'dsh.open',input:{base:w.row().number}}},current)
  let release
  w.state.before=()=>new Promise(resolve=>{release=resolve})
  try{
    assert.equal((await w.use('write',{file_path:'never.txt',content:'cancelled'})).nativeStatus,'native-timeout')
    const rev=w.inspect().revision
    assert.equal((await attempt()).research,'busy')
    assert.equal(w.inspect().revision,rev)
    assert.equal(peer.state.stats.created,0)
  }finally{release?.()}
  await w.host().cancel()
  assert.equal((await attempt()).nativeStatus,'native-ready')
  assert.equal(existsSync(join(w.root,'never.txt')),false)
})

test('native files -> real shell, Lua, optional QuickJS -> verified new file -> read after restart',async t=>{
  const w=fixture(t,{shell:true,deadlineMs:5000})
  await w.use('open')
  assert.ok(cards(w.offer())[0].capabilities.ready.includes('dsh.shell'))
  const write=async(file_path,content)=>assert.equal((await w.use('write',{file_path,content})).nativeStatus,'native-received')
  await write('data.txt','6')
  await write('code/sum.lua','local n=tonumber(stdin); local a=0; for i=1,n do a=a+i end; print(a)')
  const files=['code/sum.lua','data.txt']
  const command='cat data.txt | lua code/sum.lua > answer.txt && cat answer.txt'
  assert.equal((await w.use('shell',{files,command,save:'answer.txt'})).nativeStatus,'native-received')
  assert.equal(w.row().nativeWork.output,'21')
  assert.equal(w.row().nativeMaterial.path,'answer.txt')
  assert.equal(readFileSync(join(w.root,'answer.txt'),'utf8'),'21\n')
  assert.equal((await w.use('shell',{files,command,save:'answer.txt'})).ok,false)
  await w.restart();await w.use('open')
  assert.equal((await w.use('read',{file_path:'answer.txt'})).nativeStatus,'native-received')
  assert.equal(w.row().nativeMaterial.match,true)
  const js=typeof WebAssembly==='object'
  assert.equal(cards(w.offer())[0].nativeWorkspace.languages.includes('js'),js)
  const r=await w.use('shell',{command:"js -e 'print([1,2,3].map(x=>x*x).join())'"})
  assert.equal(r.nativeStatus,js?'native-received':'native-program-error')
  if(js)assert.equal(w.row().nativeWork.output,'1,4,9')
})
test('outside sentinel, private environment, links, old versions and failed commands never cross the bridge',async t=>{
  const w=fixture(t,{shell:true,deadlineMs:5000})
  const secret=join(w.parent,'outside.txt')
  writeFileSync(secret,'must stay private')
  await w.use('open')
  for(const path of ['../outside.txt','/etc/passwd','C:/private','x:stream','dir/../x','a\\b','/proc/self/environ','hidden.txt']){
    assert.equal((await w.use('shell',{files:[path],command:'ls'})).ok,false)
    if(path!=='hidden.txt')assert.equal((await w.use('shell',{save:path,command:'true'})).ok,false)
  }
  const run=async args=>(await w.use('shell',args)).nativeStatus
  assert.equal(await run({command:"cat '"+secret+"'"}),'native-program-error')
  await run({command:"echo changed > '"+secret+"'"})
  assert.equal(readFileSync(secret,'utf8'),'must stay private')
  assert.equal(await run({command:"echo $DAFEIYU_PROGRAM_SCOPE; lua -e 'print(io,os,require,package,debug,load,loadfile,dofile)'"}),'native-received')
  assert.equal(w.row().nativeWork.output,Array(8).fill('nil').join('\t'))
  if(typeof WebAssembly==='object'){
    assert.equal(await run({command:"js -e 'print(typeof process,typeof require,typeof fetch)'"}),'native-received')
    assert.equal(w.row().nativeWork.output,'undefined undefined undefined')
  }
  assert.equal(await run({command:'echo bad > x; exit 3',save:'x'}),'native-program-error')
  assert.equal(existsSync(join(w.root,'x')),false)
  assert.equal(await run({command:'echo bad > t; ln -s t x',save:'x'}),'native-tool-error')
  assert.equal(existsSync(join(w.root,'x')),false)
  assert.equal(await run({command:'cat t'}),'native-program-error')
  await w.use('write',{file_path:'test.txt',content:'initial'})
  writeFileSync(join(w.root,'test.txt'),'different')
  assert.equal(await run({files:['test.txt'],command:'cat test.txt'}),'native-tool-error')
  const link=join(w.root,'link.txt')
  linkSync(secret,link)
  assert.notEqual(await run({command:'echo changed > link.txt',save:'link.txt'}),'native-received')
  assert.equal(readFileSync(secret,'utf8'),'must stay private')
})
test('shell cancellation drains the worker, discards staged writes and permits reuse',async t=>{
  const w=fixture(t,{shell:true,deadlineMs:5000})
  await w.use('open')
  const task=w.use('shell',{command:"echo before > later; lua -e 'while true do end'",save:'later'})
  await new Promise(resolve=>setTimeout(resolve,300))
  assert.ok(w.host().isBusy())
  assert.equal((await w.host().cancel()).drained,true)
  assert.equal((await task).nativeStatus,'native-cancelled')
  assert.equal(existsSync(join(w.root,'later')),false)
  assert.equal((await w.use('shell',{command:'echo resumed'})).nativeStatus,'native-received')
})

test('a revoked shell or a replaced provider cannot publish a result, even from a valid offer',async t=>{
  const w=fixture(t,{shell:true,deadlineMs:5000})
  await w.use('open')
  const first=w.use('shell',{command:'sleep 0.4; echo one > item',save:'item'})
  await new Promise(r=>setTimeout(r,110))
  w.ctx.fs={...w.ctx.fs}
  assert.notEqual((await first).nativeStatus,'native-received')
  assert.ok(!existsSync(join(w.root,'item')))
  assert.ok(!cards(w.offer())[0].nativeWorkspace.tools.includes('shell'))
  await w.use('open')
  const pending=w.use('shell',{command:'sleep 0.4; echo two > item',save:'item'})
  await new Promise(r=>setTimeout(r,110))
  assert.ok(w.manage({op:'studyPermission',key:'nativeShell',enabled:false}).ok)
  assert.notEqual((await pending).nativeStatus,'native-received')
  assert.ok(!existsSync(join(w.root,'item')))
})
test('snapshot read and export require native guard receipts and cannot replace an existing file',async t=>{
  const w=fixture(t,{shell:true,deadlineMs:5000})
  await w.use('open')
  await w.use('write',{file_path:'fixture.txt',content:'sample'})
  const run=(args)=>w.use('shell',args)
  w.state.override=({out})=>out({isError:true,error:{code:'FS_ACCESS_DENIED'},content:[]})
  assert.equal((await run({files:['fixture.txt'],command:'cat fixture.txt'})).nativeStatus,'native-tool-error')
  assert.equal((await run({command:'echo sample > dest',save:'dest'})).nativeStatus,'native-tool-error')
  assert.ok(!existsSync(join(w.root,'dest')))
  w.state.override=undefined
  w.state.before=async(name)=>{if(name==='write')writeFileSync(join(w.root,'dest'),'owner')}
  assert.notEqual((await run({command:'echo sample > dest',save:'dest'})).nativeStatus,'native-received')
  assert.equal(readFileSync(join(w.root,'dest'),'utf8'),'owner')
})

test('isolated parameterized scripts use only selected snapshots and pipe tables into one guarded report',async t=>{
  const w=fixture(t,{shell:true,deadlineMs:5000})
  await w.use('open')
  const run=(command,files=[],save)=>w.use('shell',{command,files,...(save?{save}:{})})
  for(const [file_path,content] of [['data.csv','item,n\n"alpha,beta",2\nsecond,3'],['other.txt','internal'],['report.lua','print(arg[1],files["other.txt"],files["data.csv"]:sub(1,4))']])
    assert.equal((await w.use('write',{file_path,content})).nativeStatus,'native-received')
  assert.equal((await run("lua report.lua 'a b'",['data.csv','report.lua'])).nativeStatus,'native-received')
  assert.equal(w.row().nativeWork.output,'a b\tnil\titem')
  if(typeof WebAssembly==='object'){
    assert.equal((await run(`js -e 'print(argv[0], typeof files["other.txt"], files["data.csv"].slice(0,4))' ok`,['data.csv'])).nativeStatus,'native-received')
    assert.equal(w.row().nativeWork.output,'ok undefined item')
  }
  const command=`csv2json < data.csv | jq 'map(.n |= (tonumber * 2))' | json2md > report.md && cat report.md`
  assert.equal((await run(command,['data.csv'],'report.md')).nativeStatus,'native-received')
  assert.equal(readFileSync(join(w.root,'report.md'),'utf8'),'| item | n |\n| --- | --- |\n| alpha,beta | 4 |\n| second | 6 |\n')
  assert.equal((await run(command,['data.csv'],'report.md')).ok,false)
  assert.equal((await run("printf 'x,x\\n1,2' | csv2json > bad",'', 'bad')).ok,false)
  assert.equal((await run("printf 'x,x\\n1,2' | csv2json > bad",[], 'bad')).nativeStatus,'native-program-error')
  assert.equal(existsSync(join(w.root,'bad')),false)
})
test('isolated table adapters preserve quoted Unicode data and reject damaged rows and output expansion',async()=>{
  const {streamCommands}=await import('../lib/study-shell-data.mjs')
  const commands=streamCommands(65536)
  const convert=(name,stdin)=>commands.find(c=>c.name===name).execute([],{stdin})
  const text='\ufeff__proto__,label,value\r\n"甲,乙","a""b\nc",""\r\n'
  const r=await convert('csv2json',text)
  assert.deepEqual(JSON.parse(r.stdout),[{['__proto__']:'甲,乙',label:'a"b\nc',value:''}])
  for(const sep of ['csv','tsv']){
    const out=await convert('json2'+sep,r.stdout)
    assert.equal((await convert(sep+'2json',out.stdout)).stdout,r.stdout)
  }
  for(const bad of ['x,y\n1','x\n"ab','x\na"b','x\n"a"b','x,\na,b','x,x\n1,2','x'.repeat(1000)+'\n'+'1\n'.repeat(80)]){
    const result=await convert('csv2json',bad)
    assert.equal(result.exitCode,1)
    assert.equal(result.stdout,'')
  }
  for(const bad of ['[{"x":1},{"y":1}]','[{"x":[]}]','[{"x":1e500}]','{']){
    const result=await convert('json2csv',bad)
    assert.equal(result.exitCode,1)
    assert.equal(result.stdout,'')
  }
})

test('isolated skill uses its error receipt, edits the program, verifies pixels and repeats after resume',async t=>{
  const w=fixture(t,{shell:true,deadlineMs:5000}),a=fileLab(w)
  assert.ok(!w.offer().prompt.includes('lua calc.lua'))
  await w.use('open')
  assert.match(w.offer().prompt,/lua calc.lua/)
  assert.ok(!w.offer().prompt.includes('ffprobe'))
  const path='tools/invert.lua'
  const script=[
    'if arg[1]~="invert" then print(string.rep("step ",400)); error("mode mismatch") end',
    'print("P3");print("2 1");print("255")',
    'for v in stdin:gmatch("%d+") do print(255-tonumber(v)) end'
  ].join('\n')
  assert.equal((await a.write(script.replace('invert','pending'),path)).nativeStatus,'native-received')
  assert.equal((await a.write('10 20 30 40 50 60','pixels.txt')).nativeStatus,'native-received')
  const files=[path,'pixels.txt'],command='lua tools/invert.lua invert < pixels.txt'
  assert.equal((await a.call('shell',{command,files})).nativeStatus,'native-program-error')
  assert.match(a.card().nativeWorkspace.last.output,/mode mismatch/)
  assert.equal((await a.call('edit',{file_path:path,old_string:'pending',new_string:'invert'})).nativeStatus,'native-received')
  const render=async(save,values)=>{
    assert.equal((await a.call('shell',{files,save,command:command+' > '+save})).nativeStatus,'native-received')
    const pixels=['P3','2','1','255',...values.map(String)]
    assert.deepEqual(readFileSync(join(w.root,save),'utf8').trim().split(/\s+/),pixels)
    assert.equal((await a.read({},save)).nativeStatus,'native-received')
    assert.equal(a.card().nativeWorkspace.material.match,true)
  }
  await render('one.ppm',[245,235,225,215,205,195])
  await w.restart()
  await w.use('open')
  await a.write('0 1 2 253 254 255','pixels.txt')
  await render('two.ppm',[255,254,253,2,1,0])
  assert.equal(readFileSync(join(w.root,path),'utf8'),script)
})

test('verified tools alone determine the short and expanded programming directions',async t=>{
  const {privateTurn}=await import('../lib/life-prompt-budget.mjs')
  const w=fixture(t,{shell:true,deadlineMs:5000})
  const direction=()=>{
    const offer=w.book().offerStudyStart(scope)
    const turn=before=>privateTurn({offer:{...offer,window:{prompt:'x'.repeat(500),indexOnly:{prompt:'card'}}},
      before,after:[],voice:'',material:''}).prompt
    return [turn([]),turn(['x'.repeat(6500)])]
  }
  for(const text of direction())assert.doesNotMatch(text,/自写代码/)
  await w.use('open')
  for(const text of direction()){
    assert.match(text,/自写代码.*隔离运行/)
    assert.doesNotMatch(text,/本机前台命令/)
    assert.ok(!text.includes(w.root)&&!text.includes(w.sessionId))
  }
  w.ctx.fs={...w.ctx.fs}
  for(const text of direction())assert.doesNotMatch(text,/自写代码/)
  assert.doesNotMatch(w.offer().prompt,/lua calc.lua|ffprobe/)
})

async function scriptLab(t){
  const w=fixture(t,{shell:true,deadlineMs:5000}),source=fileLab(w),path='tools/scale.lua'
  await w.use('open')
  const content='print(tonumber(stdin)*tonumber(arg[1]))'
  assert.equal((await source.call('write',{file_path:path,content},{script:true})).nativeStatus,'native-received')
  assert.equal(source.card().nativeWorkspace.material.script,true)
  const topic=async title=>{
    const {id}=await w.offer().study({kind:'study',interestOnly:true,title,goal:'验证脚本复用',learningTrack:'skill'},current)
    assert.ok(id)
    return fileLab(w,id)
  }
  const target=await topic('换一份数据')
  const run=(lab=target,offer=w.offer())=>lab.call('shell',{files:[path],command:'echo 7 | lua tools/scale.lua 6'}, {},offer)
  return {w,source,path,content,target,run,topic}
}

test('workspace scripts survive restart, work outside the two-card window, and only save a fresh target file',async t=>{
  const {w,path,content,target,run,topic}=await scriptLab(t)
  await target.write('8','in.txt')
  const third=await topic('独立样本')
  assert.ok(!cards(w.offer()).some(c=>c.id===w.id&&c.nativeWorkspace))
  assert.deepEqual(third.card().nativeWorkspace.sharedScripts,[path])
  assert.equal(third.card().nativeWorkspace.references?.some(r=>r.path===path)??false,false)
  assert.equal((await run(third)).nativeStatus,'native-received')
  assert.equal(third.card().nativeWorkspace.last.output,'42')
  assert.equal(third.row().nativeMaterial,undefined)
  await w.restart()
  const open={tool:'dsh.open',input:{base:third.row().number}}
  assert.equal((await w.offer().study({kind:'study',id:third.row().id,use:open},current)).nativeStatus,'native-ready')
  assert.deepEqual(target.card().nativeWorkspace.sharedScripts,[path])
  const command='lua tools/scale.lua 4 < in.txt > product.txt && echo replaced > tools/scale.lua'
  const result=await target.call('shell',{command,files:[path,'in.txt'],save:'product.txt'})
  assert.equal(result.nativeStatus,'native-received')
  assert.equal(readFileSync(join(w.root,'product.txt'),'utf8'),'32\n')
  assert.equal(readFileSync(join(w.root,path),'utf8'),content)
  assert.equal(target.row().nativeMaterial.path,'product.txt')
  assert.equal(target.row().nativeScripts,undefined)
  assert.equal(target.row().nativeInputs[0].id,w.id)
  assert.equal((await target.call('shell',{command,files:[path,'in.txt'],save:path})).ok,false)
  assert.equal((await target.write('replacement',path)).ok,false)
  assert.equal((await target.call('edit',{file_path:path,old_string:'print',new_string:'error'})).ok,false)
  assert.equal(readFileSync(join(w.root,path),'utf8'),content)
})

test('ordinary files, guessed names, an external edit and stale or revoked offers cannot become shared scripts',async t=>{
  const {w,path,source,content,target,run}=await scriptLab(t)
  await source.write('print(91)','private.lua')
  const dispatch=files=>target.call('shell',{files,command:'ls'})
  const calls=w.state.stats.calls
  for(const files of [['private.lua'],['missing.lua'],[path,path],['../outside.lua']])assert.equal((await dispatch(files)).ok,false)
  assert.equal(w.state.stats.calls,calls)
  const external=join(w.root,'outside.lua')
  writeFileSync(external,'print(92)')
  await source.read({},'outside.lua')
  assert.equal((await source.call('write',{file_path:'outside.lua',content},{script:true})).ok,false)
  assert.equal(readFileSync(external,'utf8'),'print(92)')
  writeFileSync(join(w.root,path),'print(93)')
  assert.equal((await run()).nativeStatus,'native-tool-error')
  assert.equal(target.card().nativeWorkspace.last.output,undefined)
  writeFileSync(join(w.root,path),content)
  assert.equal((await run()).nativeStatus,'native-received')
  const stale=w.offer()
  assert.ok(w.manage({op:'processingPermission',id:w.id,enabled:false}).ok)
  assert.equal(target.card().nativeWorkspace.sharedScripts,undefined)
  assert.equal(target.card().nativeWorkspace.last,undefined)
  assert.equal((await run(target,stale)).ok,false)
  assert.equal((await run()).ok,false)
  assert.ok(w.manage({op:'processingPermission',id:w.id,enabled:true}).ok)
  assert.equal(target.card().nativeWorkspace.last,undefined)
  assert.equal((await run()).nativeStatus,'native-received')
  const old=w.offer()
  assert.equal((await source.call('edit',{file_path:path,old_string:'*',new_string:'+'})).nativeStatus,'native-received')
  assert.equal((await run(target,old)).ok,false)
  assert.equal((await run()).nativeStatus,'native-received')
  assert.equal(target.card().nativeWorkspace.last.output,'13')
  assert.equal((await source.call('write',{file_path:path,content},{script:false})).nativeStatus,'native-received')
  assert.equal((await run()).ok,false)
  assert.equal(target.card().nativeWorkspace.last,undefined)
})

test('script changes while DSH guards run never reach the worker or save results',async t=>{
  const {w,target,path}=await scriptLab(t)
  w.state.before=name=>{if(name==='read')writeFileSync(join(w.root,path),'print(95)')}
  const r=await target.call('shell',{command:'lua tools/scale.lua > forged',files:[path],save:'forged'})
  assert.notEqual(r.nativeStatus,'native-received')
  assert.equal(existsSync(join(w.root,'forged')),false)
  assert.equal(target.row().nativeWork?.output,undefined)
})

test('script discovery hides private, conflicting and old directory claims and rejects malformed records',async()=>{
  const {nativeWindow,validNative}=await import('../lib/study-native-window.mjs')
  const generation='a'.repeat(64),path='library/tool',state={enabled:true,processSelf:true}
  const material={path,entry:2,generation,digest:'b'.repeat(64)}
  const target={id:2,number:1,status:'active',origin:'self'}
  const owner={...target,id:1,number:2,nativeMaterial:material,nativeScripts:[2]}
  const host={capture:()=>({view:{tools:['read','shell']}})}
  const list=(...others)=>nativeWindow(host,{nativePath:'test',nativeGeneration:generation},[target],state,current,
    [target,...others]).describe(target).sharedScripts
  assert.deepEqual(list(owner),[path])
  for(const update of [{nativeScripts:undefined},{status:'paused'},{processing:false},{fromSession:true},
    {ownerPicture:{}},{sessionSupplement:true},{origin:'owner'},{nativeMaterial:{...material,generation:'c'.repeat(64)}}])
    assert.equal(list({...owner,...update}),undefined)
  assert.equal(list(owner,{...owner,id:3}),undefined)
  assert.equal(list(owner,{id:3,unreadable:true}),undefined)
  assert.ok(validNative(owner,current))
  for(const malformed of [[1],[2,2],[],[null],true])assert.equal(validNative({...owner,nativeScripts:malformed},current),false)
  assert.equal(validNative({...owner,nativeInputs:[{id:2,number:1,entry:1}]},current),false)
})

test('withdrawal during a shared script read cancels export, and eviction never lends an untracked path',async t=>{
  const {w,path,target,source}=await scriptLab(t)
  let revoked
  w.state.before=name=>{
    if(name==='read')revoked=w.manage({op:'processingPermission',id:w.id,enabled:false})
  }
  const result=await target.call('shell',{command:'echo 8 | lua tools/scale.lua 4 > late.txt',files:[path],save:'late.txt'})
  assert.ok(revoked.ok)
  assert.equal(result.ok,false)
  assert.equal(existsSync(join(w.root,'late.txt')),false)
  w.state.before=undefined
  assert.ok(w.manage({op:'processingPermission',id:w.id,enabled:true}).ok)
  for(let i=0;i<8;i++)assert.equal((await source.write('note','n'+i+'.txt')).nativeStatus,'native-received')
  assert.equal(source.row().nativeScripts,undefined)
  assert.equal(target.card().nativeWorkspace.sharedScripts,undefined)
  assert.equal((await target.call('shell',{files:[path],command:'cat tools/scale.lua'})).ok,false)
  assert.equal((await target.write('bad',path)).ok,false)
})

test('自主研究只引用真实工作区读回，并可按同轮原生结果复盘收束',async t=>{
  const w=fixture(t)
  const offer=()=>w.book().offer(scope,{studyTurn:{}})
  const act=p=>offer().study({kind:'study',id:w.id,...p},current)
  assert.ok((await act({reframe:{base:w.row().number,title:'读回比较',goal:'比较实际文件文本',learningTrack:'research',why:'需要核查真实输出',inquiry:{gap:'写入后文件是否一致',test:'读回原始内容核对'}}})).ok)
  assert.equal((await w.use('open')).nativeStatus,'native-ready')
  assert.equal((await w.use('write',{file_path:'sample.txt',content:'first sample'})).nativeStatus,'native-received')
  const row=w.row(),newest=row.trials.length
  const attempt={note:'实际文件样本',next:'核对之后决定',review:'只有读回才证明输出'}
  assert.equal((await act({...attempt,evidenceSteps:[newest]})).issue,'evidence-needed')
  assert.equal((await w.use('read',{file_path:'sample.txt'})).nativeStatus,'native-received')
  const observed=w.row()
  const saved=await act({...attempt,evidenceSteps:[observed.trials.length]})
  assert.ok(saved.ok,JSON.stringify(saved))
  assert.equal(w.row().step.evidenceSteps[0].entry,observed.nativeWork.entry)
  assert.equal(w.row().routine,undefined)
  const old=offer(),review={base:w.row().number,basis:'native',run:observed.nativeWork.entry,text:'确实读到了样本文本',why:'只证实这个文件，不代表计算正确'}
  const closed=await act({rethink:review,shelve:true,revisit:true})
  assert.ok(closed.ok,JSON.stringify(closed))
  assert.equal(w.row().status,'shelved')
  assert.equal(w.row().progress.attempts,1)
  assert.equal(w.row().insight.sourceEntry,observed.nativeWork.entry)
  assert.equal((await old.study({kind:'study',id:w.id,rethink:review},current)).ok,false)
  assert.equal(readFileSync(join(w.root,'sample.txt'),'utf8'),'first sample')
})
