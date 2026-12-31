// Offline integration acceptance. Point at an isolated installation of the
// pinned official packages, never at an owner's DSH home or an account.
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,rmSync,readFileSync,renameSync,existsSync,writeFileSync} from 'node:fs'
import {setTimeout as wait} from 'node:timers/promises'
import {randomUUID} from 'node:crypto'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {createNativeStudyHost} from '../lib/study-native-host.mjs'
import {createLifeSkillLearning} from '../lib/life-skill-learning.mjs'
import {projectGrant} from '../lib/study-project.mjs'

assert.ok(process.argv[2],'Provide the trusted fixture npm prefix')
const packages=resolve(process.argv[2],'node_modules','@deepseek-ai')
async function load(name){
  const dir=join(packages,name)
  const meta=JSON.parse(readFileSync(join(dir,'package.json'),'utf8'))
  assert.equal(meta.name,'@deepseek-ai/'+name)
  assert.equal(meta.version,name==='cordis'?'4.1.0':'0.2.2-rc.5')
  return import(pathToFileURL(join(dir,meta.main)))
}
const {Context}=await load('cordis')
const scope='b'.repeat(16),live=()=>true
for(const key of ['PROGRAM_SCOPE','DSH_WORKSPACE','DSH_WORKSPACE_PARENT','DSH_SHELL'])delete process.env['DAFEIYU_'+key]
// A separate disposable DSH Agent characterizes the PTC transport. The
// plugin Agent must not accept run_code, even while this control succeeds.
async function checkTransport(ctx,base){
  const cwd=join(base,'control')
  mkdirSync(cwd)
  writeFileSync(join(cwd,'sample.txt'),'only fixture data')
  const observed=[]
  const handle=await ctx.get('agents').create({sessionId:randomUUID(),meta:{cwd},setup(c){
    c.tools.restrict({allow:['read']})
    c.tools.guard(exec=>{
      observed.push([exec.name,exec.callId,exec.rootCallId,exec.parent])
      if(exec.name!=='run_code'&&exec.name!=='read')return {reason:'fixture scope'}
    })
  }})
  try{
    const id='control',args={code:'return (await tools.read({file_path:"sample.txt"})).lines',description:'Read fixture data'}
    const {results}=await ctx.get('tools').execute({agent:handle.agent,signal:AbortSignal.timeout(12000),maxParallelToolCalls:1,
      calls:[{id,type:'tool-call',name:'run_code',arguments:JSON.stringify(args)}]})
    const r=results[0].result
    assert.equal(r.isError,false,JSON.stringify(r.content))
    assert.match(JSON.stringify(r.value),/only fixture data/)
    assert.equal(observed.length,2)
    assert.deepEqual(observed[0],['run_code',id,id,undefined])
    assert.equal(observed[1][0],'read')
    assert.notEqual(observed[1][1],id)
    assert.equal(observed[1][2],id)
    assert.ok(observed[1][3])
    console.log('separate PTC control: root + nested read PASS')
  }finally{await handle.dispose()}
}
async function check(mode){
  const ctx=new Context(),base=mkdtempSync(join(tmpdir(),'next-')),stateDir=join(base,'state')
  mkdirSync(stateDir)
  let host
  try{
    ctx.provide('llm',{}) // no model methods, accounts or external traffic
    const plugins=['session-projection','session','session-persistence-jsonl','system-prompt','agent','tools',
      'sandbox-policy','fs-sandbox','working-directory','agent-loop','tool-fs']
    if(mode!=='default')plugins.push('fs-observation-policy')
    if(mode==='ptc')plugins.push('subprocess-local','sandbox-local','ptc-runtime-node','tool-executor-ptc')
    else plugins.push('tool-executor-native')
    if(mode==='shell')plugins.push('subprocess-local','sandbox-local','bash-sandbox','shell-env','tool-bash')
    for(const name of plugins){
      const p=await load('dsh-'+name)
      const config={'session-persistence-jsonl':{root:join(base,'sessions')},
        'sandbox-policy':{mode:mode==='readonly'?'read-only':'workspace-write'},
        'working-directory':{defaultDirectory:base}}[name]||{}
      await ctx.plugin(p.default??p,config).await()
    }
    const make=()=>createNativeStudyHost({ctx,stateDir})
    host=make()
    const book=()=>createLifeSkillLearning({stateDir,nativeHost:host})
    assert.ok(book().manage(scope,{op:'studyPermission',key:'autonomy',enabled:true,revision:0},live).ok)
    const inspect=()=>book().inspect(scope)
    const manage=(action,args={})=>book().workspace(scope,{action,revision:inspect().revision,...args},live)
    const {workspace:initial}=await manage('status')
    const pick={token:initial.token,parent:initial.suggestedParent,path:''}
    const {folder}=await manage('browse',pick)
    const {workspace:{root,token}}=await manage('initialize',{...pick,proof:folder.proof})
    if(mode==='shell'){
      process.env.DAFEIYU_PROGRAM_SCOPE=scope
      process.env.DAFEIYU_DSH_SHELL='verified-full'
    }
    const probe=()=>manage('probe',{token})
    const grant=()=>projectGrant(scope,inspect().study,stateDir)
    const first=await probe()
    if(mode==='ptc'||mode==='readonly'){
      assert.equal(first.status,mode==='ptc'?'no-native-tools':'host-error')
      assert.deepEqual(first.host.tools,[])
      if(mode==='ptc'){
        assert.equal(first.host.protocol,'next-ptc-only')
        if(process.argv.includes('--process'))await checkTransport(ctx,base)
        const tools=ctx.get('tools')
        assert.deepEqual(tools.selectExecutor().describe(tools.definitions()).schemas.map(d=>d.name),['run_code'])
      }
      console.log(mode,first.status,'PASS')
      return
    }
    assert.equal(first.host.protocol,'next-direct')
    if(mode==='shell'){
      assert.equal(first.host.shell,'verified-full')
      assert.ok(first.host.tools.includes('bash'))
    }else assert.deepEqual(first.host.tools,['read','write','edit'])
    const {id}=book().offerStudyStart(scope).interest({title:'合计',goal:'核对样本',learningTrack:'skill'},live)
    const row=()=>inspect().study.projects.find(r=>r.id===id)
    const use=async(tool,args)=>{
      const res=await book().offer(scope).study({kind:'study',id,use:{tool:'dsh.'+tool,input:{base:row().number,args}}},live)
      return res.nativeStatus
    }
    if(mode==='shell'){
      assert.equal(await use('bash',{command:'printf ok'}),'native-received')
      assert.equal(row().nativeWork.exitCode,0)
      assert.equal(await use('bash',{command:'exit 7'}),'native-program-error')
      assert.equal(row().nativeWork.exitCode,7)
      console.log('full sandbox + foreground exit 0/7 PASS')
      const started=join(root,'started.txt')
      const pending=use('bash',{command:'printf started > started.txt && exec sleep 15'})
      for(let i=0;i<150&&!existsSync(started);i++)await wait(20)
      assert.equal(readFileSync(started,'utf8'),'started')
      const cancel=manage('cancel',{token})
      assert.equal(await pending,'native-cancelled')
      assert.equal((await cancel).drained,true)
      assert.equal(await use('bash',{command:'printf resumed'}),'native-received')
      assert.match(row().nativeWork.output,/resumed/)
      console.log('running Bash cancellation + reuse PASS')
      return
    }
    const file_path='资料/样本.txt',file=join(root,file_path)
    assert.equal(await use('write',{file_path,content:'first'}),'native-received')
    assert.equal(readFileSync(file,'utf8'),'first')
    assert.equal(await use('read',{file_path}),'native-received')
    assert.match(row().nativeWork.output,/first/)
    assert.equal(await use('edit',{file_path,old_string:'first',new_string:'second'}),'native-received')
    assert.equal(readFileSync(file,'utf8'),'second')
    console.log('managed initialization + scoped write/read/edit PASS')
    const agent=host.capture(grant()).session.agent
    const out=await ctx.get('tools').execute({agent,signal:new AbortController().signal,maxParallelToolCalls:1,
      calls:[{id:'unsolicited',type:'tool-call',name:'write',arguments:JSON.stringify({file_path:'forbidden.txt',content:'x'})}]})
    assert.equal(out.results[0].result.isError,true)
    assert.equal(existsSync(join(root,'forbidden.txt')),false)
    await host.close()
    assert.equal(ctx.get('agents').get(agent.id),undefined)
    assert.ok(await ctx.get('sessionPersistence').stat(agent.id))
    host=make()
    assert.equal((await probe()).status,'ready')
    const resumed=host.capture(grant()).session.agent
    assert.equal(resumed.id,agent.id)
    assert.notEqual(resumed,agent)
    assert.equal(await use('read',{file_path}),'native-received')
    assert.match(row().nativeWork.output,/second/)
    assert.equal(row().nativeMaterial.match,true)
    console.log('guard denial + JSONL resume + material match PASS')
    const started=Promise.withResolvers(),release=Promise.withResolvers()
    const off=ctx.on('tools/pre-execute',async(exec,next)=>{
      if(exec.arguments.file_path?.endsWith('cancel.txt')){
        started.resolve()
        await release.promise
      }
      return next()
    })
    const pending=use('write',{file_path:'cancel.txt',content:'should not land'})
    await Promise.race([started.promise,pending.then(()=>assert.fail('missing pre-execute'))])
    const cancel=manage('cancel',{token})
    try{
      assert.equal(await pending,'native-cancelled')
      assert.equal(host.isBusy(),true)
    }finally{release.resolve();off()}
    const cancelled=await cancel
    assert.equal(cancelled.status,'cancelled')
    assert.equal(cancelled.drained,true)
    assert.equal(existsSync(join(root,'cancel.txt')),false)
    assert.equal(host.capture(grant()).session.agent,resumed)
    console.log('owner cancellation + pipeline drain PASS')
    writeFileSync(file,'external')
    assert.notEqual(await use('write',{file_path,content:'stale'}),'native-received')
    assert.equal(readFileSync(file,'utf8'),'external')
    renameSync(root,root+'-offline')
    assert.equal((await manage('status')).workspace.status,'unavailable')
    renameSync(root+'-offline',root)
    assert.equal((await probe()).status,'ready')
    assert.equal(await use('read',{file_path}),'native-received')
    assert.match(row().nativeWork.output,/external/)
    assert.equal(row().nativeMaterial.match,false)
    console.log('observation conflict + offline/restore PASS')
  }finally{
    await host?.close()
    await ctx.fiber.dispose()
    rmSync(base,{recursive:true,force:true})
  }
}
for(const mode of ['native','default','readonly','ptc'])await check(mode)
if(process.argv.includes('--process'))await check('shell')
