import {foreground,checkDshWrites,checkDshPython,withStudyPython} from './study-dsh-command.mjs'
import {runStudyShell,checkStudyShell} from './study-shell.mjs'
// DSH owns Agent lifecycle, scoped tools and execution. Life remains the decision
// maker; never send a user/model turn to the work Agent or execute a raw definition.
import {randomUUID,createHash} from 'node:crypto'
import {basename,join} from 'node:path'
import {lstatSync,readFileSync,writeFileSync,openSync,fstatSync,closeSync,readSync,constants} from 'node:fs'
import {scratch} from './study-native-scratch.mjs'
import {withNativeOperation,openNativeWorkspace,nativeFilePath,nativeSessionIds} from './study-native-workspace.mjs'

// Cordis traces a fresh proxy for each lookup. Compare only the underlying
// provider identity; always invoke the live service through its scoped proxy.
const original=Symbol.for('cordis.original')
const identityOf=v=>{
  const seen=new Set()
  while(v?.[original]&&v[original]!==v&&!seen.has(v)){seen.add(v);v=v[original]}
  return v
}
const fileTools=['read','write','edit']
const shellTools=['bash','pwsh']
const all=[...fileTools,...shellTools]
const plain=o=>o&&typeof o==='object'&&!Array.isArray(o)
const exact=(o,keys)=>plain(o)&&Object.keys(o).every(k=>keys.includes(k))
const text=(s,n)=>typeof s==='string'&&s.length<=n&&s.isWellFormed()&&!s.includes('\0')
const positive=n=>Number.isSafeInteger(n)&&n>0
const hash=b=>createHash('sha256').update(b).digest('hex')
const fail=()=>{throw Error('invalid')}
const denied={reason:'Dedicated Life work session: only the current bounded private operation is admitted.'}
const canonical=v=>Array.isArray(v)?v.map(canonical):plain(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v
const same=(a,b)=>JSON.stringify(canonical(a))===JSON.stringify(canonical(b))
const equalPath=(a,b)=>typeof a==='string'&&(process.platform==='win32'?a.toLowerCase()===b.toLowerCase():a===b)
function schemaAllows(def){
  const p=def?.parameters?.properties
  if(!plain(p)||!def.output)return false
  const required={read:['file_path'],write:['file_path','content','sandbox_permissions'],edit:['file_path','old_string','new_string','sandbox_permissions'],
    bash:['command','description','timeoutMs','sandbox_permissions'],pwsh:['command','description','timeoutMs','sandbox_permissions']}
  return required[def.name]?.every(k=>Object.hasOwn(p,k))
}
function resultText(result,root,safe){
  if(!Array.isArray(result.content)||result.content.some(c=>c?.type!=='text'||typeof c.text!=='string'))return
  // No absolute work path or raw error detail enters the private book.
  const raw=result.content.map(c=>c.text).join('\n').replace(/^<path>[^\r\n]*<\/path>\r?\n/,'').replaceAll(root,'[work]').replaceAll(root.replaceAll('\\','/'),'[work]')
  const note=raw.replaceAll('\r','').trim().slice(0,1500)
  if(note&&note.isWellFormed()&&safe(note,1500))return note
}
// A zero exit alone cannot attest to a product. Pin one small regular file,
// compare the open handle with the path before and after reading its bytes.
function programText(root,path,safe){
  try{
    const file=nativeFilePath(root,path)
    const stat=()=>lstatSync(nativeFilePath(root,path),{bigint:true})
    const stamp=s=>[s.dev,s.ino,s.size,s.ctimeNs,s.mtimeNs].join('/')
    const before=stat()
    if(!before.isFile()||before.nlink!==1n||before.ino===0n)return {status:'unverified'}
    if(before.size>24000n)return {status:'withheld'}
    const fd=openSync(file,constants.O_RDONLY|(constants.O_NOFOLLOW??0)|(constants.O_NONBLOCK??0))
    try{
      const pinned=()=>stamp(fstatSync(fd,{bigint:true}))===stamp(before)
      if(!pinned())return {status:'unverified'}
      const bytes=Buffer.alloc(Number(before.size))
      if(readSync(fd,bytes,0,bytes.length,0)!==bytes.length||!pinned()||stamp(stat())!==stamp(before))return {status:'unverified'}
      const value=bytes.toString('utf8')
      if(!bytes.equals(Buffer.from(value))||!text(value,6000)||!value.trim()||!safe(value,6000))return {status:'withheld'}
      return {digest:hash(bytes)}
    }finally{closeSync(fd)}
  }catch{return {status:'unverified'}}
}
function fsArgs(tool,args,root,safe,expectedDigest){
  const keys={read:['file_path','offset','limit'],write:['file_path','content'],edit:['file_path','old_string','new_string','replace_all']}[tool]
  if(!exact(args,keys))fail()
  const file=nativeFilePath(root,args.file_path)
  if(!safe(args.file_path,240))fail()
  if(tool==='read'){
    if(args.offset!==undefined&&!positive(args.offset)||args.limit!==undefined&&(!positive(args.limit)||args.limit>60))fail()
    return {file,args:{file_path:args.file_path,offset:args.offset??1,limit:args.limit??40}}
  }
  const contentOK=s=>text(s,6000)&&(!s.trim()||safe(s,6000))
  if(tool==='write'){
    if(!contentOK(args.content))fail()
    return {file,args:{file_path:args.file_path,content:args.content},expected:args.content}
  }
  if(!contentOK(args.old_string)||!args.old_string||!contentOK(args.new_string)||args.old_string===args.new_string||
    args.replace_all!==undefined&&typeof args.replace_all!=='boolean')fail()
  // A stale edit may already have lost its old_string. Report the version
  // conflict before matching text, then recheck again at dispatch and guard.
  const bytes=readFileSync(file)
  if(expectedDigest!==undefined&&hash(bytes)!==expectedDigest)return {stale:true}
  const before=bytes.toString('utf8')
  if(!before.includes(args.old_string)||!args.replace_all&&before.indexOf(args.old_string)!==before.lastIndexOf(args.old_string))fail()
  return {file,args:{file_path:args.file_path,old_string:args.old_string,new_string:args.new_string,replace_all:args.replace_all??false},
    expected:args.replace_all?before.replaceAll(args.old_string,()=>args.new_string):before.replace(args.old_string,()=>args.new_string)}
}
// Isolated shell commands never fall through to a DSH process.
export function createNativeStudyHost({stateDir,ctx,mainAgent=()=>undefined,mainId=()=>undefined,managedPython=()=>undefined,deadlineMs=8000,diagnosticMs=20000}){
  let session=null,busy=false,closing=false,active=null,attempt=null,pending=null,pendingIdentity=null,abortWork=null,lastCall=null
  const dedicated=nativeSessionIds(stateDir)
  const isDedicated=id=>dedicated.has(id)
  // Cordis get() is the strict, live-service lookup. Do not use a stale
  // property proxy when it reports a provider absent or unloading.
  const service=n=>typeof ctx.get==='function'?ctx.get(n):ctx[n]
  const required={agents:['create','resume','get'],tools:['getAll','get','execute'],
    sessionPersistence:['stat'],workingDirectory:['get','host'],sandboxPolicy:['resolve']}
  // NEXT 0.2.2-rc.5 has no remote Session host API. Accept only the
  // complete paired protocol, never downgrade a broken modern service.
  function nextProtocol(){
    try{
      const tools=service('tools'),wd=service('workingDirectory')
      const legacyTools='getAll' in tools,legacyHost='host' in wd
      if(!legacyTools&&!legacyHost)return 'definitions' in tools
      // A compatibility wrapper may expose both complete contracts. Prefer
      // the pinned executor only when its entire surface is present, and
      // still verify the legacy host boundary. A half-mixed API stays denied.
      return legacyTools&&legacyHost&&typeof tools.getAll==='function'&&typeof wd.host==='function'&&
        ['definitions','executable','selectExecutor','get','execute'].every(k=>typeof tools[k]==='function')&&
        typeof wd.ensure==='function'&&typeof service('fs')?.processPathFromHostPath==='function'&&
        typeof service('sessions')?.flush==='function'
    }catch{return false}
  }
  // Registry roots expose getAll like older hosts, but restrict() only
  // accepts inherited names. Scope composition and dispatch are independent.
  function scopedProtocol(){
    try{return nextProtocol()||'setRoot' in service('tools')||!!service('agentPresets')}
    catch{return true}
  }
  function hostIssues(){
    const next=nextProtocol()
    const issues=[]
    const contract=next?{...required,tools:['definitions','executable','selectExecutor','get','execute'],
      workingDirectory:['get','ensure'],fs:['processPathFromHostPath'],sessions:['flush']}:{...required}
    if(scopedProtocol()){
      contract.sessions=['flush']
      try{
        if(service('agentPresets'))contract.agentPresets=['presetForSession','composedPreset','mount']
      }catch{issues.push({service:'agentPresets',issue:'lookup-error'})}
    }
    for(const [name,methods] of Object.entries(contract)){
      let provider
      try{provider=service(name)}catch{issues.push({service:name,issue:'lookup-error'});continue}
      if(!provider){issues.push({service:name,issue:'service-unavailable'});continue}
      for(const method of methods){
        try{if(typeof provider[method]!=='function')issues.push({service:name,method,issue:'method-unavailable'})}
        catch{issues.push({service:name,method,issue:'lookup-error'})}
      }
    }
    return issues
  }
  // This is a read-only compatibility hint, never a capability or a grant.
  function compatibility(){
    const issues=hostIssues()
    if(issues.length)return {family:'incomplete',issues}
    return {family:nextProtocol()?'next':scopedProtocol()?'registry':'direct'}
  }
  const apis=()=>hostIssues().length===0
  function binding(grant){return openNativeWorkspace(stateDir,grant.scope,grant.nativePath,grant.nativeGeneration)}
  // Web registers tool-fs on the preset parent, not the global layer.
  // An existing Session selection outranks the deployment default. Never
  // join the main Agent's scope or choose a more capable fallback preset.
  function selection(presets,agent){
    const id=presets.presetForSession(agent.session)
    return id===null?presets.defaultId:id
  }
  function presetCurrent(s){
    const presets=service('agentPresets')
    return identityOf(presets)===s.presets&&(!presets||
      selection(presets,s.agent)===s.preset&&presets.composedPreset(s.agent.ctx)===s.preset)
  }
  function policy(s,grant,published=true,allowWide=false){
    try{
      if(closing||s.quarantined||s.ptcLease?.signal.aborted||!apis()||!same(binding(grant),s.binding)||s.identity!==grant.identity)return false
      const {agent}=s, {root,sessionId}=s.binding
      const wd=service('workingDirectory')
      if(s.scoped!==scopedProtocol()||s.next!==nextProtocol()||s.registry!==identityOf(service('tools'))||s.directory!==identityOf(wd))return false
      if(s.scoped&&published&&!presetCurrent(s))return false
      if(s.ptcLease&&!sameRoute(s.ptcLease.route,ptcRoute(s)))return false
      if(s.next){
        if(agent.session.header?.host!==undefined||agent.session.host!==undefined||
          typeof wd.host==='function'&&wd.host(agent.session)!==undefined||
          !equalPath(service('fs').processPathFromHostPath(root),root))return false
      }else if(wd.host(agent.session)!==undefined)return false
      if(!agent||agent===mainAgent()||mainId()===sessionId||mainId()==='session-'+sessionId||agent.id!==sessionId||agent.session?.id!==sessionId||
        !equalPath(agent.session.header?.cwd,root)||published&&service('agents').get(sessionId)!==agent||
        !equalPath(wd.get(agent.session),root))return false
      const p=service('sandboxPolicy').resolve({session:agent.session})
      return (p?.mode==='workspace-write'||allowWide&&p?.mode==='danger-full-access')&&equalPath(p.workspaceRoot,root)&&p.sessionId===sessionId&&
        (p.additionalWritableRoots===undefined||Array.isArray(p.additionalWritableRoots)&&p.additionalWritableRoots.length===0)
    }catch{return false}
  }
  // PTC is an official alternative root, not an extra permission or a
  // model-facing arbitrary program tool. Never access a private registry API.
  const registration=(name,agent)=>{
    const tools=service('tools')
    return typeof tools.getRegistration==='function'?tools.getRegistration(name,agent):tools.get(name,agent)
  }
  const installed=agent=>all.filter(name=>registration(name,agent)!==undefined)
  function roots(s){
    const tools=service('tools')
    return s.next?tools.selectExecutor(s.agent).describe(tools.definitions(s.agent)).schemas:tools.getAll(s.agent)
  }
  function ptcRoute(s){
    const tools=service('tools'),advertised=roots(s)
    if(advertised.length!==1||advertised[0].name!=='run_code')return
    const root=advertised[0],runtime=service('ptcRuntime')
    const parameters=root.parameters?.properties
    const format=runtime?.programFormat
    if(!parameters?.code||!parameters?.description||typeof s.agent.ctx?.on!=='function'||
      typeof s.agent.runMaintenance!=='function'||typeof s.agent.session?.append!=='function'||
      typeof service('agents').turnBoundaryOf!=='function'||
      runtime?.language!=='typescript'||runtime.sandboxMode===undefined||
      !['function-body','repl','script','scoped-repl'].includes(format)||
      (s.next?typeof tools.executable!=='function':typeof tools.getRegistration!=='function'||tools.get('run_code',s.agent)!==root))return
    return {root,runtime:identityOf(runtime),format,executor:s.next?identityOf(tools.selectExecutor(s.agent)):root}
  }
  const sameRoute=(a,b)=>!!a&&!!b&&a.runtime===b.runtime&&a.format===b.format&&a.executor===b.executor&&
    (a.root===b.root||same(a.root.parameters,b.root.parameters))
  function entries(s){
    const tools=service('tools'),route=ptcRoute(s)
    if(route){
      // Only real registered bindings; NEXT also requires unconditional
      // executable() identity. The PTC root does not advertise leaf names.
      if(s.next)return tools.definitions(s.agent).filter(d=>all.includes(d.name)&&tools.executable(d.name,s.agent)===d)
      return all.map(n=>registration(n,s.agent)).filter(Boolean)
    }
    if(!s.next)return tools.getAll(s.agent)
    const defs=tools.definitions(s.agent),advertised=roots(s)
    return defs.filter(d=>all.includes(d.name)&&tools.executable(d.name,s.agent)===d&&
      advertised.filter(r=>r.name===d.name).length===1)
  }
  const definition=(name,s)=>ptcRoute(s)?registration(name,s.agent):service('tools').get(name,s.agent)
  // Owner-only observation. Do not resolve, dispatch or add candidates to
  // the proof maps. A provider declaration is never a command receipt.
  async function processInfo(s,signal){
    const get=name=>{try{return service(name)}catch{return undefined}}
    const registry=get('tools'),sandbox=get('sandbox'),shell=get('shell')
    const info={registry:{},shellService:typeof shell?.resolve==='function'&&shell.sandboxMode!==undefined,
      confinement:typeof sandbox?.confine==='function',ptcRuntime:!!get('ptcRuntime'),ptcRoot:'unknown',description:'unsupported'}
    try{
      const defs=entries(s)
      for(const name of shellTools){
        const def=definition(name,s),matches=defs.filter(d=>d?.name===name)
        info.registry[name]=!def?'not-registered':matches.length!==1?'not-direct':matches[0]!==def?'definition-mismatch':
          !schemaAllows(def)?'schema-mismatch':'advertised'
      }
      const advertised=roots(s)
      info.ptcRoot=advertised.some(d=>d.name==='run_code')?'advertised':'absent'
    }catch{info.ptcRoot='unknown'}
    if(typeof sandbox?.describe!=='function')return info
    const limit=AbortSignal.any([signal,AbortSignal.timeout(Math.min(750,Math.max(1,Math.floor(deadlineMs/4))))])
    try{
      const value=await Promise.race([sandbox.describe(limit),new Promise(resolve=>{
        if(limit.aborted)resolve()
        else limit.addEventListener('abort',()=>resolve(),{once:true})
      })])
      if(identityOf(get('sandbox'))!==identityOf(sandbox))return {...info,description:'changed'}
      info.description=limit.aborted?'timeout':!value?'unreported':'reported'
      if(info.description==='reported'){
        if(['windows-acl','bwrap','landlock','seatbelt'].includes(value.runner))info.runner=value.runner
        if(['none','partial','full'].includes(value.enforcement))info.enforcement=value.enforcement
      }
    }catch{info.description=limit.aborted?'timeout':'error'}
    return info
  }
  // The official PTC executor records child dispatches in the Session log.
  // DSH's persistence validator requires an open turn for those events.
  // Reserve the dedicated Agent's official maintenance lifetime with a real
  // technical turn boundary (no model step/messages). Do not allow the
  // Agent driver to reuse its cached turn number: dispose the handle before
  // releasing this reservation, so the next resume reads the real projection.
  async function reservePtc(s){
    const route=ptcRoute(s)
    if(!route)return
    const agent=s.agent,session=agent.session,agents=service('agents')
    const boundary=agents.turnBoundaryOf(session)
    if(boundary?.openTurnStartSeq!==null||!Number.isSafeInteger(boundary.lastTurn)||boundary.lastTurn<0)fail()
    const turn=boundary.lastTurn+1
    let release,started=false
    const hold=new Promise(resolve=>{release=resolve})
    const lease={route,release,flight:null,stopping:false,signal:null,done:null,dispose:null}
    // Starting runMaintenance claims the idle driver synchronously.
    lease.done=agent.runMaintenance(async signal=>{
      lease.signal=signal
      session.append('turn/start',{turn})
      started=true
      signal.addEventListener('abort',()=>{void disposeSession(s).catch(()=>{})},{once:true})
      try{await hold}finally{
        session.append('turn/end',{turn,reason:lease.failed?{kind:'blocked'}:{kind:'completed'}})
      }
    })
    s.ptcLease=lease
    // Handle failure before any dispatch and avoid a detached rejection.
    lease.done.catch(()=>{s.quarantined=true})
    if(!started||!lease.signal||lease.signal.aborted){await disposeSession(s);fail()}
  }
  async function disposeSession(s){
    const lease=s.ptcLease
    if(!lease)return s.handle.dispose()
    if(lease.stopping)return lease.dispose||lease.done
    lease.stopping=true
    s.quarantined=true
    // Official handle disposal aborts the Agent lifetime synchronously.
    // Keep maintenance reserved until the real provider has settled; this
    // prevents a queued input from waking the stale driver during teardown.
    const disposed=Promise.resolve(s.handle.dispose())
    disposed.catch(()=>{})
    lease.dispose=(async()=>{
      try{if(lease.flight)await lease.flight.catch(()=>{})}
      finally{lease.release()}
      const settled=await Promise.allSettled([lease.done,disposed])
      if(settled.some(r=>r.status==='rejected'))fail()
    })()
    return lease.dispose
  }
  function backend(name,s){
    try{
      const route=ptcRoute(s)
      const executor=s.next?[identityOf(service('tools').selectExecutor(s.agent))]:[]
      if(route)executor.push(route.executor,route.runtime,route.format)
      if(shellTools.includes(name)){
        const shell=service('shell'),sandbox=service('sandbox')
        if(typeof shell?.resolve!=='function'||shell.sandboxMode===undefined||typeof sandbox?.confine!=='function')return
        return [shell,sandbox,service('sandboxPolicy'),service('shellEnv'),service('subprocess'),service('jobs')].map(identityOf).concat(executor)
      }
      if(fileTools.includes(name)){
        const fs=service('fs')
        return fs&&(name==='read'||fs.sandboxMode!==undefined)?[identityOf(fs),...executor]:undefined
      }
    }catch{return undefined}
  }
  const sameBackend=(a,b)=>!!a&&!!b&&a.length===b.length&&a.every((v,i)=>v===b[i])
  const hostAllowed=g=>g?.shell===true&&g.consent===true&&g.ownerSelected===true&&g.hostShell===true
  function checksForFile(s,name,defs){
    const proof=s.files.get(name)
    return !!proof&&defs.filter(x=>x.name===name).length===1&&defs.includes(proof.def)&&
      definition(name,s)===proof.def&&schemaAllows(proof.def)&&sameBackend(proof.providers,backend(name,s))
  }
  function sameInterpreter(proof){
    try{
      const now=managedPython()
      return proof.candidate===now?.command&&proof.source===now?.source
    }catch{return false}
  }
  function refreshInterpreter(s,grant){
    return hostAllowed(grant)&&[...(s.programs?.values()||[])].some(p=>!sameInterpreter(p))
  }
  function inventory(s,grant,verified=true,checks){
    if(!policy(s,grant))return []
    try{
      const defs=entries(s)
      if(!Array.isArray(defs))throw Error('inventory')
      const registry=service('tools')
      const record=(name,issue)=>{if(checks)checks[name]=issue;return []}
      return all.flatMap(name=>{
        const matches=defs.filter(d=>d?.name===name)
        const processTool=shellTools.includes(name)
        if(processTool&&!hostAllowed(grant))return record(name,grant.shell?'host-blocked':'disabled')
        if(!definition(name,s))return record(name,'not-registered')
        if(matches.length!==1)return record(name,'not-direct')
        if(definition(name,s)!==matches[0])return record(name,'definition-mismatch')
        if(!schemaAllows(matches[0]))return record(name,'schema-mismatch')
        const def=matches[0],providers=backend(name,s)
        if(!providers)return record(name,'backend-unavailable')
        if(processTool&&verified&&!fileTools.every(n=>checksForFile(s,n,defs)))return record(name,'stale-proof')
        const proof=(processTool?s.programs:s.files)?.get(name)
        if(verified&&(proof?.def!==def||!sameBackend(proof.providers,providers)))return record(name,s.toolChecks?.[name]==='ready'?'stale-proof':s.toolChecks?.[name]||'unverified')
        if(processTool&&verified&&!sameInterpreter(proof))return record(name,'stale-proof')
        if(checks)checks[name]=verified?'ready':'candidate'
        return [{name,def,providers,...(processTool&&verified?{proof}:{})}]
      })
    }catch{if(checks)for(const name of fileTools)checks[name]='inventory-error';return []}
  }
  function view(grant,{diagnostics=false}={}){
    if(!grant?.nativePath||closing)return
    try{
      const issues=hostIssues()
      if(issues.length)return {status:'host-unavailable',tools:[],...(diagnostics?{hostIssues:issues}:{})}
      binding(grant)
      if(!session)return {status:busy?'busy':attempt?.identity===grant.identity?attempt.status:'not-open',tools:[],
        ...(diagnostics&&!busy&&attempt?.identity===grant.identity&&attempt.stage?{stage:attempt.stage}:{})}
      if(!policy(session,grant))return {status:'boundary-changed',tools:[]}
      if(busy)return {status:'busy',tools:[]}
      const checks=diagnostics?{}:undefined
      const tools=inventory(session,grant,true,checks).map(d=>d.name),candidates=inventory(session,grant,false)
      const fileRefresh=candidates.some(d=>!tools.includes(d.name)&&fileTools.includes(d.name))
      const shellReady=workspaceShell(session,grant,tools)
      if(shellReady)tools.push('shell')
      const maskRefresh=session.scoped&&!same(session.globalTools,installed())
      const shellRefresh=grant.shell&&(!session.shellStatus||hostAllowed(grant)&&session.refreshPrograms===true||refreshInterpreter(session,grant))
      let protocol,ptc
      if(diagnostics){
        protocol=session.next?'next-direct':'direct'
        if(!session.next&&session.scoped){
          try{
            const roots=service('tools').getAll(session.agent)
            if(roots.length===1&&roots[0].name==='run_code')protocol='ptc-only'
          }catch{protocol='registry-unavailable'}
        }
        if(session.next){
          try{
            const registry=service('tools')
            const roots=registry.selectExecutor(session.agent).describe(registry.definitions(session.agent)).schemas
            if(roots.length===1&&roots[0].name==='run_code')protocol='next-ptc-only'
          }catch{protocol='next-unavailable'}
        }
        ptc=['ptc-only','next-ptc-only'].includes(protocol)?!ptcRoute(session)?'unsupported':
          fileTools.every(n=>tools.includes(n))?'verified':tools.length?'partial':'failed':protocol==='next-unavailable'||protocol==='registry-unavailable'?'unknown':'not-advertised'
      }
      return {status:tools.length?'ready':'no-native-tools',tools,...(protocol?{protocol,ptc,toolChecks:checks,...(grant.shell&&session.shellEvidence?{shellEvidence:session.shellEvidence}:{}),...(session.scoped?{toolScope:session.presets?'preset':'global'}:{})}:{}),refresh:fileRefresh||shellRefresh||maskRefresh,
        fileProbe:fileRefresh&&session.fileStatus==='verified'?'stale-proof':session.fileStatus||'unverified',
        shell:grant.shell?shellReady?'virtual-ready':session.shellStatus==='virtual-ready'?'stale-proof':session.shellStatus||'unverified':'disabled',
        ...(shellReady?{languages:[...session.languages]}:{}),
        ...(hostAllowed(grant)?{hostShell:Object.fromEntries(shellTools.filter(n=>tools.includes(n)).map(n=>[n,session.programs.get(n).enforcement])),hostPython:Object.fromEntries(shellTools.flatMap(n=>tools.includes(n)?[[n,session.programs.get(n).python]]:diagnostics&&session.pythonChecks?.[n]==='failed'?[[n,'failed']]:[]))}:{}),
        ...(hostAllowed(grant)?{hostPythonCommand:Object.fromEntries(shellTools.filter(n=>tools.includes(n)&&session.programs.get(n).pythonExecutable).map(n=>[n,true])),
          ...(diagnostics?{hostPythonDetails:session.pythonDetails||{}}:{})}:{}),
        ...(lastCall?.identity===grant.identity?{lastOutcome:{tool:lastCall.tool,status:lastCall.status,...(diagnostics&&lastCall.issue?{issue:lastCall.issue}:{})}}:{})}
    }catch{return {status:'workspace-unavailable',tools:[]}}
  }
  function capture(grant){
    const shown=view(grant)
    return {view:shown,session,identity:grant?.identity,definitions:shown?.status==='ready'?inventory(session,grant):[]}
  }
  // Cooperative cancellation plus caller deadline. If a broken host ignores
  // abort, leave the session quarantined and do not overlap or fallback.
  async function bounded(grant,live,fn,progress,limitMs=deadlineMs){
    if(busy||closing)return {status:'busy'}
    busy=true;pendingIdentity=grant.identity
    const controller=new AbortController()
    let reason='timeout'
    abortWork=(kind='revoked')=>{if(kind==='cancelled')reason='cancelled';else if(reason==='timeout')reason='revoked';controller.abort()}
    const tick=setInterval(()=>{try{if(!live()||closing){reason='revoked';controller.abort()}}catch{reason='revoked';controller.abort()}},50)
    const timer=setTimeout(()=>controller.abort(),limitMs)
    let release
    const abort=new Promise(resolve=>{release=()=>resolve({status:reason});controller.signal.addEventListener('abort',release,{once:true})})
    // The real provider task owns the lease. A caller timeout must never
    // release it while the first host can still touch the directory.
    const task=Promise.resolve().then(()=>withNativeOperation(stateDir,grant.scope,()=>
      controller.signal.aborted||!live()?{status:'revoked'}:fn(controller.signal)))
      .catch(e=>({status:e?.code==='LEDGER_BUSY'?'busy':'host-error'})).finally(()=>{
      clearTimeout(timer);clearInterval(tick);controller.signal.removeEventListener('abort',release);busy=false;pending=null;pendingIdentity=null;abortWork=null
    })
    pending=task
    const outcome=await Promise.race([task,abort])
    return progress&&['host-error','timeout'].includes(outcome.status)?{...outcome,stage:progress.stage}:outcome
  }
  async function dispatch(s,grant,name,args,def,live,signal,verify,precondition=()=>true){
    if(!(fileTools.includes(name)||hostAllowed(grant)&&shellTools.includes(name))||!live()||signal.aborted||!policy(s,grant)||definition(name,s)!==def)return {status:'revoked'}
    if(!precondition())return {status:'tool-error',issue:'stale-material'}
    const id='life-work-'+randomUUID()
    const route=ptcRoute(s)
    if(route&&(!s.ptcLease||s.ptcLease.signal.aborted||!sameRoute(route,s.ptcLease.route)))return {status:'unverified'}
    if(route)signal=AbortSignal.any([signal,s.ptcLease.signal])
    // Generate the complete program from the already validated request. The
    // model never supplies PTC source or selects any additional binding.
    const rootArgs=route?{code:(route.format==='function-body'?'return ': '')+
      'await tools.'+name+'('+JSON.stringify(args)+')',description:'大肥鱼自主学习 · '+name}:undefined
    const call={type:'tool-call',id,name:route?'run_code':name,arguments:JSON.stringify(rootArgs||args)}
    const token={s,id,name,args,def,live,signal,seen:false,verify,precondition,route,rootArgs}
    const routeCurrent=()=>route?sameRoute(route,ptcRoute(s)):!ptcRoute(s)
    token.routeCurrent=routeCurrent
    active=token
    try{
      // NEXT resolves executable() again after guards. Pin this one call
      // without admitting conditional tools or executing a definition directly.
      if(s.next)token.toolSet=Object.freeze({
        view:agent=>{
          if(agent!==s.agent||active!==token||signal.aborted||!live()||!policy(s,grant)||
            !verify()||!precondition()||definition(name,s)!==def||!routeCurrent()||!entries(s).includes(def))return new Map()
          return new Map([[name,def]])
        }
      })
      const flight=service('tools').execute({calls:[call],signal,agent:s.agent,maxParallelToolCalls:1,
        ...(s.next?{toolSet:token.toolSet}:{})})
      if(route)s.ptcLease.flight=flight
      const batch=await flight
      if(!live()||signal.aborted||!policy(s,grant))return {status:'revoked'}
      if(!verify()||!routeCurrent()||!entries(s).includes(def)||definition(name,s)!==def)return {status:'unverified'}
      if(!token.seen||batch?.results?.length!==1||batch.results[0].callId!==id)return {status:'unverified',issue:!token.seen?'guard-not-confirmed':'receipt-mismatch'}
      let result=batch.results[0].result
      if(route){
        // tools/result is DSH's own final, frozen nested receipt, not data
        // printed by the program. Require both root and exact guarded child.
        if(token.invalid||!token.rootToken||!token.childId||!token.childResult||!token.rootResult||
          !same(token.rootResult,result))return {status:'unverified',issue:'ptc-receipt-mismatch'}
        if(result?.isError===false){
          const sandbox=result.value?.sandbox
          if(sandbox?.mode!=='workspace-write'||sandbox.denied||!['partial','full'].includes(sandbox.enforcement))
            return {status:'unverified',issue:'ptc-sandbox-unverified'}
          result=token.childResult
        }else if(token.childResult.isError===true)result=token.childResult
        // A root failure after a successful child is never acknowledged.
      }
      if(result?.isError===true){
        // Never relay raw paths or tool/provider messages. Only fixed codes.
        const known=/^(FS_(NOT_FOUND|NOT_OBSERVED|STALE_VERSION|IO_ERROR|ABORTED|PERMISSION_DENIED|SANDBOX_DENIED|ACCESS_DENIED|STALE|CONFLICT)|SANDBOX_DENIED|SANDBOX_UNAVAILABLE|DENIED)$/
        const issue=[result.error?.code,result.error?.info?.code].find(v=>typeof v==='string'&&known.test(v))
        return {status:'tool-error',issue:issue||'tool-error'}
      }
      if(result?.isError!==false)return {status:'unverified'}
      return {status:'received',result}
    }finally{if(route){s.ptcLease.flight=null;if(signal.aborted||token.invalid)s.ptcLease.failed=true}if(active===token)active=null}
  }
  async function probeFiles(s,grant,live,signal){
    const candidates=inventory(s,grant,false).filter(x=>fileTools.includes(x.name))
    s.shellEvidence=undefined;s.shellStatus=undefined
    s.files=new Map();s.programs=new Map();s.pythonChecks={};s.pythonDetails={};s.toolChecks={}
    if(!candidates.length){s.fileStatus='unavailable';return}
    const root=s.binding.root
    let probe
    try{
      probe=scratch(root,'life-probe-')
      const dir=probe.root
      const nonce=randomUUID(),next=randomUUID(),writePath=basename(dir)+'/write.txt',readPath=basename(dir)+'/read.txt'
      const writeFile=join(dir,'write.txt'),readFile=join(dir,'read.txt')
      for(const file of [writeFile,readFile])probe.expect(file,[nonce,next])
      const run=async(name,path,args,confirm,absent=false)=>{
        const entry=candidates.find(x=>x.name===name)
        if(!entry||signal.aborted||!live())return false
        const file=nativeFilePath(root,path)
        const verify=()=>probe.current()&&equalPath(nativeFilePath(root,path),file)&&sameBackend(entry.providers,backend(name,s))
        const unchanged=()=>probe.current()&&verify()&&
          (name==='write'?!lstatSync(file,{throwIfNoEntry:false}):name!=='edit'||readFileSync(file,'utf8')===nonce)
        let r
        try{r=await dispatch(s,grant,name,{file_path:s.next?file:path,...args},entry.def,live,signal,verify,unchanged)}
        catch{r={status:'host-error'}}
        let ok=false
        try{ok=r.status==='received'&&verify()&&confirm(r.result)}catch{}
        if(!absent){
          s.toolChecks[name]=ok?'ready':r.issue||(r.status==='received'?'effect-mismatch':r.status)
          if(ok)s.files.set(name,{def:entry.def,providers:entry.providers})
        }
        return ok
      }
      const read=(path,expected,absent=false)=>run('read',path,{offset:1,limit:10},
        r=>r.content?.some(c=>c.type==='text'&&typeof c.text==='string'&&c.text.includes(expected)),absent)
      if(candidates.some(c=>c.name==='write')){
        await read(writePath,nonce,true)
        await run('write',writePath,{content:nonce},()=>readFileSync(writeFile,'utf8')===nonce)
      }
      if(signal.aborted||!live())return
      // A failed or misdirected write must never be overwritten by our
      // own read canary; independently prove read/edit against fresh bytes.
      const path=s.files.has('write')?writePath:readPath,file=s.files.has('write')?writeFile:readFile
      if(!probe.current())fail()
      if(!s.files.has('write')){nativeFilePath(root,path);writeFileSync(file,nonce,{flag:'wx'})}
      await read(path,nonce)
      if(signal.aborted||!live())return
      await run('edit',path,{old_string:nonce,new_string:next,replace_all:false},()=>readFileSync(file,'utf8')===next)
      s.fileStatus=s.files.size===candidates.length?'verified':s.files.size?'partial':'probe-failed'
    }catch{
      s.fileStatus=s.files.size?'partial':'probe-failed'
      for(const {name} of candidates)if(!s.toolChecks[name])s.toolChecks[name]='local-canary-error'
    }finally{
      try{probe?.remove()}catch{
        s.files.clear();s.fileStatus='probe-failed'
        for(const {name} of candidates)s.toolChecks[name]='cleanup-retained'
      }
    }
  }
  function workspaceShell(s,grant,tools){
    return grant.shell===true&&s.shellStatus==='virtual-ready'&&fileTools.every(n=>tools.includes(n))
  }
  async function probeShell(s,grant,live,signal){
    s.shellEvidence=undefined
    s.shellStatus='unverified'
    const complete=()=>fileTools.every(n=>inventory(s,grant).some(d=>d.name===n))
    if(!grant.shell||!complete())return
    const languages=await checkStudyShell(signal)
    const ok=!!languages
    if(signal.aborted||!live()||!complete())return
    s.languages=languages
    s.shellStatus=ok?'virtual-ready':'probe-failed'
    s.shellEvidence={shell:{status:ok?'ready':'failed',kind:'memory',hostShell:false}}
    if(hostAllowed(grant))await probePrograms(s,grant,live,signal)
  }
  // Leave the outer abort in charge before DSH can promote a timed-out job.
  const processArgs=command=>({command,description:'大肥鱼自主学习 · DSH 前台命令',timeoutMs:diagnosticMs+deadlineMs})
  function programCurrent(s,grant,entry,verified){
    if(s!==session||!hostAllowed(grant))return false
    const defs=inventory(s,grant,verified)
    if(!defs.some(d=>d.name===entry.name&&d.def===entry.def&&sameBackend(d.providers,entry.providers)&&
      (!verified||d.proof===entry.proof)))return false
    if(verified)return true // verified inventory already checked all file proofs
    return fileTools.every(n=>defs.some(d=>d.name===n&&d.def===s.files.get(n)?.def&&
      sameBackend(d.providers,s.files.get(n).providers)))
  }
  async function probePrograms(s,grant,live,signal){
    s.programs=new Map();s.pythonChecks={};s.pythonDetails={}
    const candidates=inventory(s,grant,false).filter(d=>shellTools.includes(d.name))
    if(!candidates.length)return
    const info=await processInfo(s,signal)
    for(const entry of candidates){
      const {name,def}=entry
      s.toolChecks[name]='probe-failed'
      if(signal.aborted||!live()||!programCurrent(s,grant,entry,false))continue
      if(['changed','error','timeout'].includes(info.description)||info.enforcement==='none')continue
      try{
        const root=s.binding.root
        const run=async command=>{
          const args=processArgs(command)
          const verify=()=>programCurrent(s,grant,entry,false)&&timeoutOK(s,args)
          if(!verify()){s.toolChecks[name]='timeout-unverified';return}
          const r=await dispatch(s,grant,name,args,def,live,signal,verify)
          if(r.status==='received')return foreground(r.result,root,equalPath)
          s.toolChecks[name]=r.issue||r.status
        }
        const enforcement=await checkDshWrites(name,root,run)
        if(!enforcement&&s.toolChecks[name]==='probe-failed')s.toolChecks[name]='boundary-unverified'
        if(!enforcement||info.enforcement&&info.enforcement!==enforcement||
          signal.aborted||!live()||!programCurrent(s,grant,entry,false))continue
        s.pythonChecks[name]='failed'
        s.toolChecks[name]='python-unverified'
        let candidate
        try{candidate=managedPython()}catch{continue}
        s.pythonDetails[name]={selection:candidate?.command?(candidate.source==='configured'?'configured':'managed'):'path',stage:'fixture-or-cleanup'}
        const python=await checkDshPython(name,root,run,candidate)
        s.pythonDetails[name]={selection:python.selection,stage:python.stage}
        if(python.enforcement&&python.enforcement!==enforcement)s.pythonDetails[name].stage='enforcement-changed'
        if(python.enforcement!==enforcement||!['verified','not-installed'].includes(python.status)||
          signal.aborted||!live()||!programCurrent(s,grant,entry,false))continue
        s.pythonChecks[name]=python.status
        const proof={...entry,enforcement,python:python.status,pythonExecutable:python.executable,
          candidate:candidate?.command,source:candidate?.source}
        if(!sameInterpreter(proof))continue
        s.programs.set(name,proof)
        s.toolChecks[name]='ready'
      }catch{/* optional host failures never withdraw verified file or isolated tools */}
    }
  }
  function timeoutOK(s,args){
    const policy=service('sandboxPolicy').resolve({session:s.agent.session})
    const spec=service('shell').resolve({...args,workdir:s.binding.root,sandboxPolicy:policy})
    return positive(spec?.timeoutMs)&&spec.timeoutMs>deadlineMs&&
      (!spec.workdir||equalPath(spec.workdir,s.binding.root))&&(!spec.sandboxPolicy||same(spec.sandboxPolicy,policy))
  }
  async function executeProgram(grant,name,args,live,safe,ticket){
    const s=session,entry=ticket?.definitions?.find(d=>d.name===name)
    if(!s||!hostAllowed(grant)||!entry||ticket.identity!==grant.identity||ticket.session!==s||
      !exact(args,['command','save'])||!text(args.command,3600)||!safe(args.command,3600)||!args.command.trim()||
      !programCurrent(s,grant,entry,true))fail()
    const {save}=args,{root}=s.binding
    if(save!==undefined&&!safe(save,240))fail()
    // save is a local receipt request. Never rewrite or rerun the command.
    const unused=()=>{
      try{return save===undefined||!lstatSync(nativeFilePath(root,save),{throwIfNoEntry:false})}
      catch{return false}
    }
    const proof=s.programs.get(name),request=processArgs(withStudyPython(name,args.command,proof.pythonExecutable))
    return bounded(grant,live,async signal=>{
      if(!unused())return {status:'tool-error'}
      const verify=()=>s.programs.get(name)===proof&&programCurrent(s,grant,entry,true)&&timeoutOK(s,request)
      const info=await processInfo(s,signal)
      if(!verify()||['changed','error','timeout'].includes(info.description)||
        info.enforcement&&info.enforcement!==proof.enforcement){
        s.programs.delete(name)
        return {status:'unverified'}
      }
      let r
      try{r=await dispatch(s,grant,name,request,entry.def,live,signal,verify,unused)}
      finally{
        if(!r||signal.aborted)s.programs.delete(name)
        if(signal.aborted)s.refreshPrograms=true
      }
      if(r.issue==='stale-material')return {status:'tool-error'}
      const value=r.status==='received'&&foreground(r.result,s.binding.root,equalPath)
      if(!value||value.enforcement!==proof.enforcement){
        s.programs.delete(name)
        return {status:r.status==='received'?'unverified':r.status}
      }
      const output=resultText(r.result,s.binding.root,safe)
      const receipt={status:value.exitCode===0?'received':'program-error',exitCode:value.exitCode,...(output?{output}:{})}
      if(value.exitCode!==0||save===undefined)return receipt
      const recorded=programText(root,save,safe)
      if(!verify()||!live()||signal.aborted)return {status:'revoked'}
      return recorded.digest?{...receipt,...recorded}:recorded
    })
  }
  async function open(grant,live,{refresh=false,filesOnly=false,diagnostic=false}={}){
    if(!grant?.nativePath)return {status:'host-unavailable'}
    const issues=hostIssues()
    if(issues.length)return {status:'host-unavailable',hostIssues:issues}
    const progress={stage:'binding'}
    return bounded(grant,live,async signal=>{
      let bound
      try{bound=binding(grant)}catch{return {status:'workspace-unavailable'}}
      dedicated.add(bound.sessionId)
      // NEXT filters are fixed at setup. Rebuild a changed mask on an
      // explicit open so late file providers can join the same durable ID.
      if(session&&(!policy(session,grant)||!!ptcRoute(session)!==!!session.ptcLease||session.scoped&&(!same(session.globalTools,installed())||refresh&&session.presets))){
        const prev=session;session=null;await disposeSession(prev)
      }
      if(!session){
        if(service('agents').get(bound.sessionId))return {status:'session-busy'}
        const s={binding:bound,identity:grant.identity,next:nextProtocol(),scoped:scopedProtocol(),
          registry:identityOf(service('tools')),directory:identityOf(service('workingDirectory')),agent:null,handle:null,files:new Map()}
        const restrict=(agentCtx,agent)=>{
          if(s.scoped&&!presetCurrent(s)||!live()||signal.aborted||!policy(s,grant,false))fail()
          s.globalTools=s.scoped?installed():all
          // restrict() accepts inherited names (including preset tools).
          // Freeze only the dedicated Agent's visible subset before publish.
          const allow=s.scoped?installed(agent):all
          progress.stage='restriction'
          agentCtx.tools.restrict({allow})
          agentCtx.tools.guard(exec=>{
            try{
              const p=active
              if(!p||p.s!==s||exec.agent!==agent||exec.rootCallId!==p.id||exec.host!==undefined||
                !p.live()||p.signal.aborted||exec.signal.aborted||!policy(s,grant)||!p.verify()||!p.precondition()||!p.routeCurrent())return denied
              const pinned=()=>s.next?exec.toolSet===p.toolSet&&p.toolSet.view(agent).get(p.name)===p.def&&
                (exec.definition===undefined||exec.definition===p.def):exec.definition===p.def
              if(p.route){
                if(exec.name==='run_code'&&exec.callId===p.id&&!p.rootToken&&exec.parent===undefined&&
                   same(exec.arguments,p.rootArgs)&&(s.next?exec.toolSet===p.toolSet:exec.definition===p.route.root)&&exec.token){
                  p.rootToken=exec.token
                  return
                }
                const parent=s.next?exec.parent:exec.parent?.token
                if(p.rootToken&&parent===p.rootToken&&(s.next||exec.parent.host===undefined)&&
                  exec.name===p.name&&exec.callId!==p.id&&!p.seen&&same(exec.arguments,p.args)&&pinned()){
                  p.seen=true;p.childId=exec.callId
                  return
                }
                p.invalid=true
                return denied
              }
              if(p.seen||exec.callId!==p.id||exec.parent!==undefined||exec.name!==p.name||!same(exec.arguments,p.args)||!pinned())return denied
              p.seen=true
            }catch{return denied}
          })
          if(typeof agentCtx.on==='function')agentCtx.on('tools/result',(exec,result)=>{
            const p=active
            if(!p?.route||p.s!==s||exec.agent!==agent||exec.rootCallId!==p.id)return
            if(exec.callId===p.childId&&exec.name===p.name&&(s.next?exec.parent:exec.parent?.token)===p.rootToken&&!p.childResult)
              p.childResult=result
            else if(exec.callId===p.id&&exec.name==='run_code'&&exec.token===p.rootToken&&!p.rootResult)
              p.rootResult=result
            else p.invalid=true
          })
        }
        let presetIssue
        const mount=async(presets,agentCtx,agent)=>{
          try{
            const id=selection(presets,agent)
            if(typeof id!=='string'||!id||agent.ctx!==agentCtx)fail()
            const composed=presets.composedPreset(agentCtx)
            if(composed===undefined){
              if((await presets.mount(agentCtx,id))?.id!==id)fail()
            }else if(composed!==id)fail()
            s.preset=id
          }catch{
            presetIssue={service:'agentPresets',method:'mount',issue:'lookup-error'}
            fail()
          }
          restrict(agentCtx,agent)
          return {commit(){
            if(!live()||signal.aborted||!policy(s,grant,false)||!presetCurrent(s))fail()
          }}
        }
        const setup=(agentCtx,agent)=>{
          progress.stage='policy'
          s.agent=agent
          // On a NEW dedicated session only, a deployment-wide full-access
          // default may be narrowed through DSH's own preset writer. Never
          // widen read-only, rewrite resumed permissions or change main.
          if(snapshot===undefined&&policy(s,grant,false,true)&&!policy(s,grant,false)){
            const presets=service('permissionPresets')
            if(typeof presets?.set==='function'&&typeof presets.resolve==='function'){
              const spec=presets.resolve('workspace-write')
              if(spec?.sandbox==='workspace-write'&&spec.approval==='ask')presets.set(agent.session,'workspace-write')
            }
          }
          if(!policy(s,grant,false)||!live()||signal.aborted||typeof agentCtx.tools?.restrict!=='function'||typeof agentCtx.tools?.guard!=='function')fail()
          const presets=s.scoped?service('agentPresets'):undefined
          s.presets=identityOf(presets)
          if(!presets){
            if(s.scoped&&(agent.session.header?.agentPreset!=null||
              agent.session.events?.some(e=>e.type==='agent-preset/selected'))){
              presetIssue={service:'agentPresets',issue:'service-unavailable'}
              fail()
            }
            return restrict(agentCtx,agent)
          }
          progress.stage='preset'
          return mount(presets,agentCtx,agent)
        }
        progress.stage='history'
        const snapshot=await service('sessionPersistence').stat(bound.sessionId,{signal})
        const validHeader=h=>h?.id===bound.sessionId&&equalPath(h.cwd,bound.root)&&
          h.parentSession===undefined&&(!s.next||h.host===undefined)
        if(snapshot!==undefined&&!validHeader(snapshot?.header))return {status:'session-conflict'}
        if(!live()||signal.aborted||closing)return {status:'revoked'}
        let handle
        try{
          progress.stage=snapshot===undefined?'create':'resume'
          handle=snapshot===undefined?
            await service('agents').create({sessionId:bound.sessionId,meta:{cwd:bound.root},setup,signal}):
            await service('agents').resume({resumeSessionId:bound.sessionId,setup,signal})
        }catch(e){
          if(presetIssue)return {status:'host-unavailable',hostIssues:[presetIssue]}
          throw e
        }
        s.handle=handle
        if(handle.agent!==s.agent||!policy(s,grant)||!live()||signal.aborted){await handle.dispose();return {status:'boundary-changed'}}
        // NEXT JSONL lazily materializes an empty Session. Native tool
        // batches add no model turn, so make the header durable explicitly.
        try{
          if(s.scoped&&snapshot===undefined){
            progress.stage='flush'
            if(!await service('sessions').flush(s.agent.session))fail()
            const saved=await service('sessionPersistence').stat(bound.sessionId,{signal})
            if(!validHeader(saved?.header))fail()
            if(!policy(s,grant)||!live()||signal.aborted){await handle.dispose();return {status:'revoked'}}
          }
        }catch(e){await handle.dispose();throw e}
        try{await reservePtc(s)}catch(e){await disposeSession(s);throw e}
        session=s
      }
      progress.stage='files'
      if(refresh||session.fileStatus===undefined||inventory(session,grant,false).some(d=>fileTools.includes(d.name)&&!inventory(session,grant).some(v=>v.name===d.name)))
        await probeFiles(session,grant,live,signal)
      let process
      if(!filesOnly&&grant.shell&&(refresh||!session.shellStatus||session.shellStatus==='unverified'||hostAllowed(grant)&&session.refreshPrograms===true||refreshInterpreter(session,grant))){
        session.refreshPrograms=false
        progress.stage='shell'
        await probeShell(session,grant,live,signal)
      }
      if(session?.quarantined)return {status:'unverified'}
      if(!live()||signal.aborted||!policy(session,grant))return {status:'revoked'}
      if(diagnostic&&!process)process=await processInfo(session,signal).catch(()=>({description:'error'}))
      if(!live()||signal.aborted||!policy(session,grant))return {status:'revoked'}
      const tools=inventory(session,grant).map(d=>d.name)
      if(workspaceShell(session,grant,tools))tools.push('shell')
      return {status:tools.length?'ready':'no-native-tools',tools,...(diagnostic&&process?{process}:{})}
    },progress).then(r=>{
      if(r.status!=='busy')attempt={identity:grant.identity,status:r.status,stage:r.stage}
      return diagnostic&&r.status!=='busy'?{...r,stage:r.stage||progress.stage}:r
    })
  }
  async function executeShell(grant,args,live,safe,ticket,sources,profileData){
    const s=session
    if(!exact(args,['command','files','save'])||!text(args.command,3600)||!safe(args.command,3600)||
       ticket?.session!==s||ticket?.identity!==grant.identity||!ticket?.view?.tools.includes('shell')||
       !Array.isArray(sources)||sources.length>8||!same(args.files??[],sources.map(v=>v.path)))fail()
    const {root}=s.binding
    const proof=name=>ticket.definitions.find(d=>d.name===name)
    function current(){
      const defs=inventory(s,grant)
      return live()&&s===session&&workspaceShell(s,grant,defs.map(d=>d.name))&&defs.filter(d=>fileTools.includes(d.name)).every(d=>
        proof(d.name)?.def===d.def&&sameBackend(proof(d.name).providers,d.providers))
    }
    if(!current())fail()
    return bounded(grant,live,async signal=>{
      const valid=()=>!signal.aborted&&current()
      const files=[]
      // Local inputs and borrowed scripts both require exact versions and DSH guards
      // before admitting content. Never use a formatted tool result as program text.
      for(const {path,digest} of sources){
        if(!valid()||!safe(path,240))return {status:'revoked'}
        const file=nativeFilePath(root,path)
        const verify=()=>valid()&&equalPath(nativeFilePath(root,path),file)
        const read=()=>verify()?readFileSync(file):undefined
        const matches=()=>{const bytes=read();return bytes&&hash(bytes)===digest}
        if(!matches())return {status:'tool-error'}
        const r=await dispatch(s,grant,'read',{file_path:s.next?file:path,offset:1,limit:60},
          proof('read').def,live,signal,verify,matches)
        if(r.status!=='received')return {status:r.status}
        const bytes=read()
        if(!bytes||hash(bytes)!==digest)return {status:'tool-error'}
        const content=bytes.toString('utf8')
        if(!bytes.equals(Buffer.from(content))||!text(content,6000)||content.trim()&&!safe(content,6000))return {status:'withheld'}
        files.push([path,content])
      }
      const save=args.save
      const unused=()=>valid()&&!lstatSync(nativeFilePath(root,save),{throwIfNoEntry:false})
      if(save!==undefined&&(!safe(save,240)||!unused()))return {status:'tool-error'}
      if(!valid())return {status:'revoked'}
      if(profileData!==undefined){
        if(files.length>=8||!safe(profileData,6000))return {status:'withheld'}
        files.push(['cognition.json',profileData])
      }
      const result=await runStudyShell({command:args.command,files,save},signal)
      if(!valid())return {status:'revoked'}
      if(!['received','program-error'].includes(result.status))return {status:result.status}
      const {status,exitCode,output,saved}=result
      const receipt={status,exitCode,...(output&&text(output,1500)&&safe(output,1500)?{output}:{})}
      if(status!=='received'||save===undefined)return receipt
      if(!text(saved,6000)||saved.trim()&&!safe(saved,6000))return {status:'withheld'}
      if(!unused())return {status:'tool-error'}
      const file=nativeFilePath(root,save)
      const verify=()=>valid()&&equalPath(nativeFilePath(root,save),file)
      const r=await dispatch(s,grant,'write',{file_path:s.next?file:save,content:saved},
        proof('write').def,live,signal,verify,unused)
      if(r.status!=='received')return {status:r.status}
      if(!verify()||!readFileSync(file).equals(Buffer.from(saved)))return {status:'unverified'}
      return {...receipt,digest:hash(Buffer.from(saved))}
    })
  }
  async function call(grant,name,args,live,safe,ticket,expectedDigest,{readOnlyReference=false,measure,diagnostic=false,sources,profileData}={}){
    if(name==='shell'||shellTools.includes(name)){
      const r=name!=='shell'?await executeProgram(grant,name,args,live,safe,ticket):await executeShell(grant,args,live,safe,ticket,sources,profileData)
      if(!diagnostic)lastCall={identity:grant.identity,tool:name,status:r.status}
      return r
    }
    if(!fileTools.includes(name))fail()
    const s=session,offered=ticket?.definitions?.find(d=>d.name===name),now=s&&inventory(s,grant).find(d=>d.name===name)
    if(!offered||!now||ticket.session!==s||ticket.identity!==grant.identity||offered.def!==now.def||
      !sameBackend(offered.providers,now.providers))fail()
    if(busy||closing)return {status:'busy'}
    const {root}=s.binding
    const prepared=fsArgs(name,args,root,safe,expectedDigest)
    if(prepared.stale)return {status:'tool-error',issue:'stale-material'}
    // Only the vetted host-internal absolute path is passed to NEXT.
    // Model-facing arguments and receipts always remain relative.
    if(s.next)prepared.args.file_path=prepared.file
    const verify=()=>sameBackend(offered.providers,backend(name,s))&&equalPath(nativeFilePath(root,args.file_path),prepared.file)
    return bounded(grant,live,async signal=>{
      const compare=name==='read'&&expectedDigest!==undefined
      const digest=()=>{try{return verify()?hash(readFileSync(prepared.file)):undefined}catch{return undefined}}
      const before=compare&&live()&&!signal.aborted&&policy(s,grant)?digest():undefined
      const precondition=()=>{
        if(name==='read')return !readOnlyReference||digest()===expectedDigest
        if(expectedDigest===undefined)return true
        if(expectedDigest!==null)return digest()===expectedDigest
        try{return verify()&&!lstatSync(prepared.file,{throwIfNoEntry:false})}catch{return false}
      }
      const r=await dispatch(s,grant,name,prepared.args,offered.def,live,signal,verify,precondition)
      if(r.status!=='received')return {status:r.status,...(r.issue?{issue:r.issue}:{})}
      try{if(!verify())return {status:'unverified'}}catch{return {status:'unverified'}}
      if(name==='read'){
        const output=resultText(r.result,root,safe)
        let sample
        if(measure&&verify())sample=readFileSync(prepared.file)
        const after=sample?hash(sample):compare?digest():undefined
        if(readOnlyReference&&(before!==expectedDigest||after!==expectedDigest))
          return {status:'tool-error',issue:'stale-material'}
        let practice
        if(output&&measure&&before===expectedDigest&&after===expectedDigest){
          const text=sample.toString('utf8')
          if(sample.equals(Buffer.from(text))&&safe(text,1200))practice=measure(text)
        }
        return output?{status:'received',output,...(practice?{practice}:{}),...(compare?{match:before===expectedDigest&&after===expectedDigest,
          ...(before&&before===after?{observedDigest:before}:{})}:{})}:{status:'withheld'}
      }
      // Success must agree with actual bytes, not merely a tool message.
      let bytes
      try{bytes=readFileSync(prepared.file)}catch{return {status:'unverified'}}
      return bytes.equals(Buffer.from(prepared.expected))?{status:'received',digest:hash(bytes)}:{status:'unverified'}
    },undefined,diagnostic?diagnosticMs:deadlineMs).then(r=>{if(!diagnostic)lastCall={identity:grant.identity,tool:name,status:r.status,issue:r.issue};return r})
  }
  async function drainDiagnostic(){
    const task=pending
    if(!task)return
    let timer
    try{await Promise.race([task,new Promise(resolve=>{timer=setTimeout(resolve,2000)})])}
    finally{clearTimeout(timer)}
  }
  async function cancel(grant){
    if(closing)return {status:'closing',drained:false}
    if(!busy||!pending){
      if(grant?.scope){
        try{return await withNativeOperation(stateDir,grant.scope,()=>({status:'idle',drained:true}))}
        catch(e){return {status:e?.code==='LEDGER_BUSY'?'busy':'unavailable',drained:false}}
      }
      return {status:'idle',drained:true}
    }
    if(grant&&pendingIdentity!==grant.identity)return {status:'conflict',drained:false}
    // Cancellation is cooperative. Keep the dedicated Session alive, but wait
    // for the provider to actually close before reporting a recoverable state.
    if(typeof abortWork==='function')abortWork('cancelled')
    if(pending){
      let timer
      try{
        await Promise.race([pending,new Promise(resolve=>{timer=setTimeout(resolve,deadlineMs)})])
      }finally{clearTimeout(timer)}
    }
    return {status:busy?'busy':'cancelled',drained:!busy}
  }
  async function close(){
    closing=true
    abortWork?.()
    // Keep the guard installed until the owned batch drains. Never re-open a
    // quarantined session. The host's own disposal also drains its scope.
    if(pending)await pending
    const s=session
    if(s){session=null;await disposeSession(s)}
  }
  return {view,compatibility,capture,open,call,close,cancel,drainDiagnostic,isDedicated,isBusy:()=>busy||closing,reserve:id=>dedicated.add(id)}
}
