// Offline integration acceptance. Point at an isolated installation of the
// pinned official packages, never at an owner's DSH home or an account.
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,rmSync,readFileSync,renameSync,existsSync,writeFileSync} from 'node:fs'
import {setTimeout as wait} from 'node:timers/promises'
import {randomUUID} from 'node:crypto'
import {spawnSync} from 'node:child_process'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {createNativeStudyHost} from '../lib/study-native-host.mjs'
import {createLifeSkillLearning} from '../lib/life-skill-learning.mjs'
import {openNativeWorkspace} from '../lib/study-native-workspace.mjs'
import {projectGrant} from '../lib/study-project.mjs'
import {checkPythonMedia} from './native-python-media-fixture.mjs'

assert.ok(process.argv[2],'Provide the trusted fixture npm prefix')
const requireMedia=process.argv.includes('--require-python-media'),requireNoPython=process.argv.includes('--require-no-python')
const requireManaged=process.argv.includes('--require-managed-python')
assert.ok(!requireManaged||requireMedia,'Managed runtime acceptance also requires Python media')
assert.ok(!(requireMedia&&requireNoPython),'Select one Python acceptance mode')
if(requireMedia||requireNoPython)assert.ok(process.argv.includes('--require-host-shell'),'Python acceptance requires --require-host-shell')
const packages=resolve(process.argv[2],'node_modules','@deepseek-ai')
const series=JSON.parse(readFileSync(join(packages,'dsh-tools','package.json'),'utf8')).version
const pinned={
  '0.2.2-rc.5':['4.1.0','1.1.0'],
  '0.3.0-rc.5':['4.2.1','1.2.1'],
  '0.4.0-rc.2':['4.3.0','1.3.0'],
  '0.4.1-alpha.1':['4.3.1-alpha.2','1.3.1-alpha.2']
}
assert.ok(Object.hasOwn(pinned,series))
// npm resolves the compatible Cordis preview pair together. Do not accept a mixed pair.
if(series==='0.4.1-alpha.1'&&JSON.parse(readFileSync(join(packages,'cordis','package.json'),'utf8')).version==='4.3.1-alpha.3')
  pinned[series]=['4.3.1-alpha.3','1.3.1-alpha.3']
const registry=series!=='0.2.2-rc.5'
const ptcSupported=series!=='0.3.0-rc.5'
const requirePtc=process.argv.includes('--require-ptc')&&ptcSupported
async function load(name,prefix=packages,version=series){
  const [cordis,loader]=pinned[version]
  const dir=join(prefix,name)
  const meta=JSON.parse(readFileSync(join(dir,'package.json'),'utf8'))
  assert.equal(meta.name,'@deepseek-ai/'+name)
  assert.equal(meta.version,name==='cordis'?cordis:name==='cordis-plugin-loader'?loader:version)
  return import(pathToFileURL(join(dir,meta.main)))
}
const {Context}=await load('cordis')
const scope='b'.repeat(16),live=()=>true
for(const key of ['PROGRAM_SCOPE','DSH_WORKSPACE','DSH_WORKSPACE_PARENT','DSH_SHELL'])delete process.env['DAFEIYU_'+key]
// A separate disposable DSH Agent characterizes the PTC transport. The
// plugin Agent must still reject unsolicited run_code, even while this control succeeds.
async function checkTransport(ctx,base){
  const cwd=join(base,'control')
  mkdirSync(cwd)
  writeFileSync(join(cwd,'sample.txt'),'only fixture data')
  writeFileSync(join(cwd,'blocked.txt'),'blocked fixture sentinel')
  let allowedRoot
  const observed=[]
  const handle=await ctx.get('agents').create({sessionId:randomUUID(),meta:{cwd},setup(c){
    c.tools.restrict({allow:['read']})
    c.tools.guard(exec=>{
      observed.push([exec.name,exec.callId,exec.rootCallId,exec.parent])
      if(exec.rootCallId!==allowedRoot||exec.host!==undefined||
        (exec.name==='run_code'?exec.callId!==allowedRoot||exec.parent!==undefined:
          exec.name!=='read'||!exec.parent||exec.callId===allowedRoot||exec.arguments.file_path!=='sample.txt'))
        return {reason:'fixture scope'}
    })
  }})
  try{
    const id='control',args={code:registry?'inspect(await tools.read({file_path:"sample.txt"}))':'return (await tools.read({file_path:"sample.txt"})).lines',description:'Read fixture data'}
    allowedRoot=id
    const {results}=await ctx.get('tools').execute({agent:handle.agent,signal:AbortSignal.timeout(12000),maxParallelToolCalls:1,
      calls:[{id,type:'tool-call',name:'run_code',arguments:JSON.stringify(args)}]})
    const r=results[0].result
    assert.equal(r.isError,false,JSON.stringify(r.content))
    assert.match(JSON.stringify(registry?r.content:r.value),/only fixture data/)
    assert.equal(observed.length,2)
    assert.deepEqual(observed[0],['run_code',id,id,undefined])
    assert.equal(observed[1][0],'read')
    assert.notEqual(observed[1][1],id)
    assert.equal(observed[1][2],id)
    assert.ok(observed[1][3])
    console.log('separate PTC control: root + nested read PASS')
    allowedRoot='control-denied'
    const badCode=registry?'inspect(await tools.read({file_path:"blocked.txt"}))':'return (await tools.read({file_path:"blocked.txt"})).lines'
    const blocked=await ctx.get('tools').execute({agent:handle.agent,signal:AbortSignal.timeout(12000),maxParallelToolCalls:1,
      calls:[{id:allowedRoot,type:'tool-call',name:'run_code',arguments:JSON.stringify({code:badCode,description:'Denied fixture reference'})}]})
    assert.ok(observed.some(([name,callId,root,parent])=>name==='read'&&root===allowedRoot&&callId!==root&&parent))
    assert.doesNotMatch(JSON.stringify(blocked.results),/blocked fixture sentinel/)
    console.log('separate PTC control: nested guard denial PASS')
  }finally{await handle.dispose()}
}
// Optional isolated upgrade fixture. Produce the JSONL header with the old
// official writer, dispose that host, then use the new reader on the same ID.
async function seedPrevious(base,root,sessionId){
  const oldDir=resolve(process.argv[process.argv.indexOf('--upgrade-from')+1],'node_modules','@deepseek-ai')
  const previous=name=>load(name,oldDir,'0.2.2-rc.5')
  const {Context}=await previous('cordis')
  const ctx=new Context()
  try{
    ctx.provide('llm',{})
    for(const name of ['session-projection','session','session-persistence-jsonl','system-prompt','agent','tools',
      'sandbox-policy','fs-sandbox','working-directory','agent-loop','tool-executor-native']){
      const p=await previous('dsh-'+name)
      const config={'session-persistence-jsonl':{root:join(base,'sessions')},
        'sandbox-policy':{mode:'workspace-write'},'working-directory':{defaultDirectory:base}}[name]||{}
      await ctx.plugin(p.default??p,config).await()
    }
    const handle=await ctx.get('agents').create({sessionId,meta:{cwd:root}})
    try{assert.ok(await ctx.get('sessions').flush(handle.agent.session))}finally{await handle.dispose()}
    assert.equal((await ctx.get('sessionPersistence').stat(sessionId)).header.id,sessionId)
  }finally{await ctx.fiber.dispose()}
}
async function check(mode){
  const ctx=new Context(),base=mkdtempSync(join(tmpdir(),'next-')),stateDir=join(base,'state')
  mkdirSync(stateDir)
  let host
  try{
    ctx.provide('llm',{}) // no model methods, accounts or external traffic
    const plugins=['session-projection','session','session-persistence-jsonl','system-prompt','agent','tools',
      'sandbox-policy','fs-sandbox','working-directory','agent-loop']
    if(registry)plugins.splice(1,2,'session-store','session-persistence-jsonl','session-data-persisted')
    const web=mode.startsWith('web')
    if(!web)plugins.push('tool-fs') // Web disables the global tool-fs row.
    if(!web&&mode!=='default')plugins.push('fs-observation-policy')
    if(mode==='web-ptc')plugins.push('subprocess-local','sandbox-local','ptc-runtime-node')
    if(mode==='ptc')plugins.push('subprocess-local','sandbox-local','ptc-runtime-node','tool-executor-ptc')
    else plugins.push('tool-executor-native')
    if(mode==='ptc'&&process.argv.includes('--require-ptc'))plugins.push(process.platform==='win32'?'pwsh-sandbox':'bash-sandbox','shell-env',process.platform==='win32'?'tool-pwsh':'tool-bash')
    if(mode==='shell'||mode==='preflight')plugins.push('subprocess-local','sandbox-local',process.platform==='win32'?'pwsh-sandbox':'bash-sandbox','shell-env',process.platform==='win32'?'tool-pwsh':'tool-bash')
    if(mode==='shell'&&process.argv.includes('--require-ptc'))plugins.push('ptc-runtime-node')
    for(const name of plugins){
      const p=await load('dsh-'+(registry?name.replace('tool-executor','tool-registry'):name))
      const config={'session-persistence-jsonl':{root:join(base,'sessions')},
        'sandbox-policy':{mode:mode==='readonly'?'read-only':'workspace-write'},
        'working-directory':{defaultDirectory:base}}[name]||{}
      await ctx.plugin(p.default??p,config).await()
    }
    let registerFiles
    if(web){
      const {default:Loader}=await load('cordis-plugin-loader')
      ctx.baseUrl=pathToFileURL(join(packages,'..','..','fixture.mjs')).href
      await ctx.plugin(Loader,{baseUrl:ctx.baseUrl}).await()
      const {default:Registry}=await load('dsh-agent-preset-registry')
      await ctx.plugin(Registry,{default:'standard'}).await()
      const presets=ctx.get('agentPresets')
      const fsRow={id:'tool-fs',name:'@deepseek-ai/dsh-tool-fs',config:{applyPatch:false}}
      const rows=[fsRow]
      if(mode==='web-ptc')rows.push({id:'tool-executor-ptc',name:registry?'@deepseek-ai/dsh-tool-registry-ptc':'@deepseek-ai/dsh-tool-executor-ptc'})
      registerFiles=()=>presets.register({id:'standard',plugins:rows})
      if(mode!=='web-late')await registerFiles()
      await presets.register({id:'minimal',plugins:[{...fsRow,config:{read:false,write:false,edit:false}}]})
      await presets.register({id:'reader',plugins:[{...fsRow,config:{write:false,edit:false}}]})
      assert.equal(ctx.get('tools').get('read'),undefined)
      if(mode!=='web-late')await presets.resolve()
    }
    let managed
    if(mode==='shell'&&requireManaged){
      const venv=join(stateDir,'.venv')
      const r=spawnSync(process.platform==='win32'?'python':'python3',['-m','venv','--without-pip','--system-site-packages',venv],{encoding:'utf8',timeout:30000})
      assert.equal(r.status,0,r.stderr)
      managed=join(venv,process.platform==='win32'?'Scripts/python.exe':'bin/python')
      assert.ok(existsSync(managed))
    }
    const make=()=>createNativeStudyHost({ctx,stateDir,managedPython:()=>managed?{command:managed}:undefined})
    host=make()
    const events=[]
    const book=()=>createLifeSkillLearning({stateDir,nativeHost:host,onWorkspaceActivity:e=>events.push(e)})
    const guided=mode==='web-start'||mode==='shell'||mode==='ptc'&&requirePtc
    const setup=guided?{setup:true,previewOnly:false}:{}
    if(!guided)assert.ok(book().manage(scope,{op:'studyPermission',key:'autonomy',enabled:true,revision:0},live).ok)
    const inspect=()=>book().inspect(scope)
    const manage=(action,args={})=>book().workspace(scope,{action,revision:inspect().revision,...args},live)
    const {workspace:initial,compatibility}=await manage('status')
    assert.equal(compatibility.family,registry?'registry':'next')
    const pick={token:initial.token,parent:initial.suggestedParent,path:''}
    const {folder}=await manage('browse',pick)
    const {workspace:{root,token}}=await manage('initialize',{...pick,proof:folder.proof,...setup})
    if(guided){
      if((mode==='shell'||mode==='ptc'&&requirePtc)&&(process.argv.includes('--host-shell')||process.argv.includes('--require-host-shell'))){
        const trial=await manage('start',{token,...setup,mode:'native',allowOutsideRead:true})
        if(trial.status==='activated'){
          assert.ok(inspect().study.hostShellConfigured)
          assert.ok(Object.keys(inspect().study.nativeHost.hostShell).length)
          console.log('Native start PASS',mode,series,inspect().study.nativeHost.hostShell,inspect().study.nativeHost.hostPython)
          const {diagnostic:d}=await manage('diagnostic',{token,learning:true,program:true})
          assert.equal(d.learning.program?.status,'verified',JSON.stringify(d.learning))
          assert.equal(d.learning.program.steps.length,4)
          assert.equal(d.passed,true)
          console.log('native new text + read + isolated replay + check PASS',series,d.protocol)
          if(mode==='ptc'){
            assert.equal(d.ptc,'verified');assert.equal(d.hostShellPassed,true);assert.equal(d.learning.status,'verified')
            console.log('PTC native host + 13 learning steps PASS',series)
            const tool=process.platform==='win32'?'pwsh':'bash'
            const {id}=book().offerStudyStart(scope).interest({title:'取消核验',goal:'确认真实前台取消',learningTrack:'skill'},live)
            const use=command=>book().offer(scope).study({kind:'study',id,use:{tool:'dsh.'+tool,
              input:{base:inspect().study.projects.find(x=>x.id===id).number,args:{command}}}},live)
            const marker=join(root,'ptc-started.txt'),late=join(root,'ptc-late.txt')
            const pending=use(tool==='bash'?'printf started > ptc-started.txt; sleep 25; printf late > ptc-late.txt':
              'Set-Content ptc-started.txt started; Start-Sleep -Seconds 25; Set-Content ptc-late.txt late')
            for(let i=0;i<500&&!existsSync(marker);i++)await wait(10)
            assert.ok(existsSync(marker),'Official child must really start before cancellation')
            const cancelled=manage('cancel',{token})
            assert.equal((await pending).nativeStatus,'native-cancelled')
            assert.equal((await cancelled).drained,true)
            assert.equal(existsSync(late),false)
            assert.ok(!inspect().study.nativeHost.tools.includes(tool))
            assert.equal(await book().prepareStudyWorkspace(scope,live),'ready')
            assert.equal((await use(tool==='bash'?'printf resumed':'Write-Output resumed')).nativeStatus,'native-received')
            console.log('PTC real child cancellation + drain + next command PASS',series)
          }
          assert.ok((await manage('hostShell',{enabled:false,token,previewOnly:false})).ok)
        }else{
          assert.equal(trial.status,'native-unavailable')
          assert.ok(!inspect().study.enabled&&!inspect().study.hostShellBound)
          console.log('Native start denied without grant',series,trial.host?.toolChecks)
          if(mode==='ptc'&&requirePtc)assert.fail('PTC did not verify native mode')
        }
      }
      if(!inspect().study.enabled)assert.equal((await manage('start',{token,...setup,mode:'isolated'})).status,'activated')
      assert.ok(inspect().study.nativeShellConfigured)
      assert.ok(!process.env.DAFEIYU_PROGRAM_SCOPE&&!process.env.DAFEIYU_DSH_SHELL)
      if(mode==='web-start'){
        const before=inspect().revision
        await host.close()
        host=make()
        assert.equal(await book().prepareStudyWorkspace(scope,live),'ready')
        assert.equal(inspect().revision,before)
        assert.ok(inspect().study.workspaceReady)
        const {diagnostic:d}=await manage('diagnostic',{token,learning:true})
        assert.equal(d.shellAdmission.source,'directory')
        assert.equal(d.learning.status,'verified')
        assert.equal(d.learning.steps.length,13)
        console.log('directory choice + automatic JSONL resume + 13 steps without startup variables PASS')
        return
      }
    }
    const probe=()=>manage('probe',{token})
    const grant=()=>projectGrant(scope,inspect().study,stateDir)
    let migrated
    if(mode==='web-upgrade'){
      migrated=openNativeWorkspace(stateDir,scope,root,grant().nativeGeneration).sessionId
      await seedPrevious(base,root,migrated)
      assert.equal((await ctx.get('sessionPersistence').stat(migrated))?.header.id,migrated)
    }
    if(mode==='web'||mode==='web-selected'){
      // An old dev.72 header without a composition, or a persisted, narrower
      // choice different from the host default. Keep the same durable ID.
      const {sessionId}=openNativeWorkspace(stateDir,scope,root,grant().nativeGeneration)
      const old=await ctx.get('agents').create({sessionId,meta:{cwd:root}})
      if(mode==='web-selected')await ctx.get('agentPresets').select(old.agent,'reader')
      await ctx.get('sessions').flush(old.agent.session)
      await old.dispose()
      assert.ok(await ctx.get('sessionPersistence').stat(sessionId))
    }
    if(mode==='web-late'){
      const missing=await probe()
      assert.equal(missing.status,'host-unavailable')
      assert.deepEqual(missing.hostIssues,[{service:'agentPresets',method:'mount',issue:'lookup-error'}])
      assert.ok(!JSON.stringify(events).includes('standard'))
      await registerFiles()
      assert.deepEqual((await probe()).host.tools,['read','write','edit'])
      console.log('unavailable preset + later registration PASS')
      return
    }
    const first=await probe()
    if(mode==='ptc')console.log('PTC initial',JSON.stringify({status:first.status,host:first.host}))
    if(web){
      assert.equal(first.host.toolScope,'preset')
      assert.equal(events.at(-1).toolScope,'preset')
      assert.equal(ctx.get('tools').get('read'),undefined)
      assert.ok(!JSON.stringify(events).includes(root))
      const agent=host.capture(grant()).session.agent
      if(migrated){assert.equal(agent.id,migrated);console.log('previous official JSONL + same ID PASS')}
      const presets=ctx.get('agentPresets')
      assert.equal(presets.composedPreset(agent.ctx),mode==='web-selected'?'reader':'standard')
      if(mode==='web-ptc'){
        assert.equal(first.host.protocol,registry?'ptc-only':'next-ptc-only')
        if(requirePtc){assert.deepEqual(first.host.tools,['read','write','edit']);console.log('preset-only PTC file tools PASS')}
        else if(!ptcSupported)assert.deepEqual(first.host.tools,[])
        else console.log('preset PTC probe',first.host.toolChecks)
        console.log('preset PTC root check PASS')
        return
      }
      if(mode==='web-selected'){
        assert.deepEqual(first.host.tools,['read'])
        const ticket=host.capture(grant())
        await presets.select(agent,'minimal')
        assert.equal(host.view(grant()).status,'boundary-changed')
        await assert.rejects(host.call(grant(),'read',{file_path:'hidden.txt'},live,live,ticket))
        const disabled=await probe()
        assert.equal(disabled.status,'no-native-tools')
        assert.equal(disabled.host.toolChecks.read,'not-registered')
        assert.deepEqual(disabled.host.tools,[])
        assert.equal(host.capture(grant()).session.agent.id,agent.id)
        console.log('saved reader + live switch + disabled preset + same ID PASS')
        return
      }
      assert.deepEqual(first.host.tools,['read','write','edit'])
      assert.equal(ctx.get('tools').get('apply_patch',agent),undefined)
      console.log('Web preset-only tool-fs + legacy blank Session PASS')
    }
    if(mode==='preflight'){
      const {diagnostic:d}=await manage('diagnostic',{token,learning:true})
      console.log('passive preflight',JSON.stringify(d))
      const tool=process.platform==='win32'?'pwsh':'bash'
      assert.equal(d.process.registry[tool],'advertised')
      assert.equal(d.process.shellService,true)
      assert.equal(d.process.confinement,true)
      assert.equal(d.shellMode,'startup-not-authorized')
      assert.equal(d.toolChecks[tool],'disabled')
      assert.equal(d.shellEvidence,undefined)
      assert.equal(d.shellPassed,null)
      assert.equal(d.learning.status,'verified')
      assert.equal(d.overall,'limited')
      return
    }
    if(['web','web-upgrade','native','default'].includes(mode)){
      const before=inspect().revision
      const {diagnostic:d}=await manage('diagnostic',{token,learning:true})
      console.log('disk diagnostic',mode,JSON.stringify(d))
      assert.equal(d.learning.status,'verified')
      assert.equal(d.learning.steps.length,13)
      assert.equal(d.learning.journalCleanup,'removed')
      assert.equal(d.learning.cleanup,'removed')
      assert.equal(d.overall,'limited')
      assert.equal(d.shellPassed,null)
      assert.ok(!JSON.stringify(d).includes(root)&&!JSON.stringify(d).includes(scope))
      assert.equal(inspect().revision,before)
    }
    if(['native','ptc','shell'].includes(mode)){
      const revision=inspect().revision
      const {diagnostic:d}=await manage('diagnostic',{token})
      console.log('owner diagnostic',mode,JSON.stringify(d))
      assert.equal(inspect().revision,revision)
      if(mode!=='ptc')assert.equal(d.ptc,'not-advertised')
      else if(requirePtc)assert.equal(d.ptc,'verified')
      assert.ok(!JSON.stringify(d).includes(root))
      if(mode==='native'){
        assert.equal(d.passed,true)
        assert.equal(d.fileProbe,'verified')
        assert.equal(d.shell,'disabled')
      }else if(mode==='ptc'){
        if(requirePtc){assert.equal(d.passed,true);assert.equal(d.status,'ready')}
        else if(!ptcSupported){assert.equal(d.passed,false);assert.equal(d.status,'no-native-tools');assert.equal(d.ptc,'unsupported')}
        assert.equal(d.process.ptcRuntime,true)
        assert.equal(d.process.ptcRoot,'advertised')
      }else{
        assert.equal(d.shellMode,'authorized')
        if(process.argv.includes('--require-ptc')){assert.equal(d.process.ptcRuntime,true);assert.equal(d.process.ptcRoot,'absent')}
        assert.equal(d.fileProbe,'verified')
        assert.equal(d.shellAdmission.source,'directory')
        assert.equal(d.shellEvidence?.shell?.kind,'memory')
        assert.equal(d.shellPassed,true)
      }
          }
    if(mode==='ptc'||mode==='readonly'){
      if(mode==='readonly'||!ptcSupported){assert.equal(first.status,mode==='ptc'?'no-native-tools':'host-error');assert.deepEqual(first.host.tools,[])}
      if(mode==='ptc'&&requirePtc){assert.equal(first.status,'ready');assert.deepEqual(first.host.tools,['read','write','edit','shell'])}
      if(mode==='ptc'){
        assert.equal(first.host.protocol,registry?'ptc-only':'next-ptc-only')
        const dedicated=host.capture(grant()).session.agent
        const denied=await ctx.get('tools').execute({agent:dedicated,signal:AbortSignal.timeout(12000),maxParallelToolCalls:1,
          calls:[{id:'unsolicited-ptc',type:'tool-call',name:'run_code',arguments:JSON.stringify({code:'await tools.write({file_path:"unsolicited.txt",content:"must not write"})',description:'Unauthorized fixture' })}]})
        assert.equal(denied.results[0].result.isError,true)
        assert.equal(existsSync(join(root,'unsolicited.txt')),false)
        console.log('dedicated PTC root denied by actual host PASS')
        if(process.argv.includes('--process'))await checkTransport(ctx,base)
        if(requirePtc){
          const {diagnostic:d}=await manage('diagnostic',{token,learning:true,program:true})
          assert.equal(d.learning.program?.status,'verified',JSON.stringify(d.learning))
          assert.equal(d.learning.program.steps.length,2)
          assert.equal(d.ptc,'verified');assert.equal(d.learning.status,'verified');assert.equal(d.shellPassed,true);assert.equal(d.hostShell,undefined)
          console.log('PTC isolated file transport + 13 learning steps PASS',series)
          const id=dedicated.id
          await host.close()
          host=make()
          assert.equal(await book().prepareStudyWorkspace(scope,live),'ready')
          const resumed=host.capture(grant()).session.agent
          assert.equal(resumed.id,id)
          const events=resumed.session.snapshotEvents()
          assert.ok(events.some(e=>e.type==='tool/ptc-dispatch'))
          assert.ok(events.some(e=>e.type==='turn/end'))
          assert.ok(!events.some(e=>['user/message','assistant/message','step/start','tool/call'].includes(e.type)))
          const {diagnostic:after}=await manage('diagnostic',{token,learning:true})
          assert.equal(after.ptc,'verified');assert.equal(after.learning.status,'verified')
          console.log('PTC real Session close + durable resume + learning PASS',series)
        }
        const tools=ctx.get('tools')
        assert.deepEqual(registry?tools.getAll().map(d=>d.name):tools.selectExecutor().describe(tools.definitions()).schemas.map(d=>d.name),['run_code'])
      }
      console.log(mode,first.status,'PASS')
      return
    }
    assert.equal(first.host.protocol,registry?'direct':'next-direct')
    if(mode==='shell'){
      assert.equal(first.host.shell,'virtual-ready')
      assert.deepEqual(first.host.tools,['read','write','edit','shell'])
    }else assert.deepEqual(first.host.tools,['read','write','edit'])
    const {id}=book().offerStudyStart(scope).interest({title:'合计',goal:'核对样本',learningTrack:'skill'},live)
    const row=()=>inspect().study.projects.find(r=>r.id===id)
    const use=async(tool,args,options={})=>{
      const res=await book().offer(scope).study({kind:'study',id,use:{tool:'dsh.'+tool,input:{base:row().number,args,...options}}},live)
      return res.nativeStatus
    }
    if(mode==='shell'){
      const shell='shell'
      assert.equal(await use('write',{file_path:'sum.lua',content:'local a=0;for i=1,6 do a=a+i end;print(a)'}),'native-received')
      assert.equal(await use(shell,{command:'lua sum.lua > answer.txt && cat answer.txt',files:['sum.lua'],save:'answer.txt'}),'native-received')
      assert.equal(row().nativeWork.output,'21')
      assert.equal(readFileSync(join(root,'answer.txt'),'utf8'),'21\n')
      assert.equal(await use('read',{file_path:'answer.txt'}),'native-received')
      assert.equal(row().nativeMaterial.match,true)
      assert.equal(await use(shell,{command:'exit 7'}),'native-program-error')
      assert.equal(row().nativeWork.exitCode,7)
      assert.equal(await use(shell,{command:'cat /etc/passwd'}),'native-program-error')
      const pending=use(shell,{command:"echo incomplete > started.txt; lua -e 'while true do end'",save:'started.txt'})
      for(let i=0;i<100&&!host.isBusy();i++)await wait(10)
      await wait(250)
      const cancel=manage('cancel',{token})
      assert.equal(await pending,'native-cancelled')
      assert.equal((await cancel).drained,true)
      assert.equal(existsSync(join(root,'started.txt')),false)
      assert.equal(await use(shell,{command:'echo resumed'}),'native-received')
      assert.match(row().nativeWork.output,/resumed/)
      assert.equal(await use(shell,{command:"printf 'item,n\\na,7' | csv2json | jq -r '.[0].n'"}),'native-received')
      assert.equal(row().nativeWork.output,'7')
      if(process.argv.includes('--host-shell')||process.argv.includes('--require-host-shell')){
        const tool=process.platform==='win32'?'pwsh':'bash'
        const toggle=enabled=>manage('hostShell',{enabled,token,allowOutsideRead:enabled,previewOnly:false})
        const selected=await toggle(true)
        assert.ok(selected.ok)
        const view=inspect().study.nativeHost
        if(view.tools.includes(tool)){
          // Only this fixture's temporary file. Never read arbitrary machine files.
          const path=join(root,'..','fixture.txt')
          writeFileSync(path,'outside-fixture',{flag:'wx'})
          assert.equal(await use(tool,{command:tool==='bash'?'cat ../fixture.txt':'Get-Content ../fixture.txt'}),'native-received')
          assert.match(row().nativeWork.output,/outside-fixture/)
          console.log('Host opt-in + fixture read PASS',view.hostShell,view.hostPython)
          if(requireNoPython){
            assert.equal(view.hostPython[tool],'not-installed')
            console.log('No Python on shell PATH + native still available PASS')
          }
          if(requireMedia){
            assert.equal(view.hostPython[tool],'verified')
            const python=tool==='bash'?'"$DAFEIYU_STUDY_PYTHON"':'& $env:DAFEIYU_STUDY_PYTHON'
            assert.equal(view.hostPythonCommand[tool],true)
            if(requireManaged){
              const {host}=await manage('status')
              assert.equal(host.hostPythonDetails[tool].selection,'managed')
              assert.equal(await use(tool,{command:python+' -c "import sys; assert sys.prefix != sys.base_prefix; print(42)"'}),'native-received')
              console.log('Plugin-managed virtual environment selected inside actual native DSH PASS')
            }
            await checkPythonMedia({root,use,row,tool,python,hostPython:managed||(tool==='bash'?'python3':'python')})
            // Restart the Life adapter on the same persisted Session and grant;
            // no cached command/Python proof may be carried across.
            await host.close()
            host=make()
            assert.equal(await book().prepareStudyWorkspace(scope,live),'ready')
            assert.equal(inspect().study.nativeHost.hostPython[tool],'verified')
            assert.equal(await use(tool,{command:python+' -c "print(42)"'}),'native-received')
            assert.match(row().nativeWork.output,/42/)
            console.log('native persisted grant + fresh Python proof after resume PASS')
          }
        }else{
          assert.equal(selected.status,'native-unavailable')
          assert.equal(inspect().study.hostShellBound,false)
          console.log('Host command unavailable, checking denial',selected.host?.toolChecks)
          assert.ok(!process.argv.includes('--require-host-shell'),'Host shell required but unavailable')
          assert.ok(view.tools.includes('shell'))
        }
        assert.ok((await toggle(false)).ok)
        assert.ok(!inspect().study.nativeHost.tools.includes(tool))
        assert.notEqual(await use(tool,{command:tool==='bash'?'echo revoked':'Write-Output revoked'}),'native-received')
      }
      console.log('DSH read/write + virtual Lua + exit 7 + isolation + cancellation + resume PASS')
      return
    }
    const file_path='资料/样本.txt',file=join(root,file_path)
    assert.equal(await use('write',{file_path,content:'first'}),'native-received')
    assert.equal(readFileSync(file,'utf8'),'first')
    assert.equal(await use('read',{file_path},{check:{required:['second']}}),'native-received')
    const trial=row().nativePractice
    assert.equal(trial.result.passed,false)
    assert.match(row().nativeWork.output,/first/)
    assert.equal(await use('edit',{file_path,old_string:'first',new_string:'second'}),'native-received')
    assert.equal(readFileSync(file,'utf8'),'second')
    assert.equal(await use('read',{file_path},{retry:trial.entry}),'native-received')
    assert.equal(row().nativePractice.previous.result.passed,false)
    assert.equal(row().nativePractice.result.passed,true)
    console.log('verified file check + revised sample under same rules PASS')
    console.log('managed initialization + scoped write/read/edit PASS')
    assert.equal(await use('write',{file_path:'other.txt',content:'other'}),'native-received')
    assert.equal(row().nativeMaterials[0].path,file_path)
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
    assert.equal(row().nativeMaterials[0].match,true)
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
    assert.equal(row().nativeMaterials[0].match,false)
    assert.equal(await use('edit',{file_path,old_string:'external',new_string:'reviewed'}),'native-received')
    assert.equal(readFileSync(file,'utf8'),'reviewed')
    assert.equal(row().nativeMaterial.path,file_path)
    assert.equal(row().nativeMaterials[0].path,'other.txt')
    console.log('multi-file conflict + offline/restore + reviewed edit PASS')
    // Actual component transfer through the private offer, not a simulated
    // provider or a copied source. The source head and current write pin
    // must still match on dispatch.
    const source=row()
    const target=(await book().offer(scope).study({kind:'study',interestOnly:true,title:'引用样例',goal:'校验借阅资料',learningTrack:'skill'},live)).id
    assert.ok(target)
    const targetRow=()=>inspect().study.projects.find(r=>r.id===target)
    const borrow=(from,offered=book().offer(scope))=>offered.study({kind:'study',id:target,use:{tool:'dsh.read',
      input:{base:targetRow().number,args:{file_path},...(from?{from}:{})}}},live)
    const pin={id,number:source.number,entry:source.nativeMaterial.entry}
    assert.equal((await borrow(pin)).nativeStatus,'native-received')
    assert.match(targetRow().nativeWork.output,/reviewed/)
    assert.equal(targetRow().nativeMaterial,undefined)
    const oldOffer=book().offer(scope)
    assert.ok(book().manage(scope,{op:'processingPermission',id,enabled:false,revision:inspect().revision},live).ok)
    assert.equal((await borrow(pin,oldOffer)).ok,false)
    assert.equal((await borrow()).ok,false)
    assert.equal((await borrow(pin)).ok,false)
    console.log('cross-topic versioned read + source revocation PASS')
  }finally{
    await host?.close()
    await ctx.fiber.dispose()
    rmSync(base,{recursive:true,force:true})
  }
}
if(process.argv.includes('--upgrade-from')){assert.ok(registry);await check('web-upgrade')}
for(const mode of process.argv.includes('--direct-runtime-only')?['shell']:process.argv.includes('--ptc-only')?['web-ptc']:['web-start','web','web-late','web-selected','web-ptc','native','default','readonly','preflight','shell'])await check(mode)
if(!process.argv.includes('--direct-runtime-only')&&process.argv.includes('--process')){
  // PTC failure must not suppress independent shell evidence, and vice versa.
  for(const mode of ['ptc']){
    try{await check(mode)}catch(error){
      console.error(mode,'process acceptance failed:',String(error.message))
      process.exitCode=1
    }
  }
}else if(!process.argv.includes('--direct-runtime-only'))await check('ptc')
