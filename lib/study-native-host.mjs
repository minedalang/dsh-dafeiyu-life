// DSH owns Agent lifecycle, scoped tools and execution. Life remains the decision
// maker; never send a user/model turn to the work Agent or execute a raw definition.
import {randomUUID,createHash} from 'node:crypto'
import {basename,dirname,join} from 'node:path'
import {lstatSync,readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs'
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
function shellFacts(v,root){
  return v?.kind==='foreground'&&equalPath(v.cwd,root)&&v.sandbox?.mode==='workspace-write'&&
    v.sandbox.enforcement==='full'&&v.sandbox.runnerFailed!==true&&v.sandbox.remote!==true&&
    v.stopped===undefined&&v.timedOut!==true&&v.aborted!==true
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
const shellArgs=(command,description)=>({command,description,timeoutMs:30000})
// Shell is an explicit owner opt-in to DSH's *file effects* sandbox (not a
// confidentiality/network sandbox). Full enforcement + actual two-sided probe
// required; a partial backend never gains arbitrary command execution.
export function createNativeStudyHost({stateDir,ctx,mainAgent=()=>undefined,mainId=()=>undefined,deadlineMs=8000}){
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
      if(closing||s.quarantined||!apis()||!same(binding(grant),s.binding)||s.identity!==grant.identity)return false
      const {agent}=s, {root,sessionId}=s.binding
      const wd=service('workingDirectory')
      if(s.scoped!==scopedProtocol()||s.next!==nextProtocol()||s.registry!==identityOf(service('tools'))||s.directory!==identityOf(wd))return false
      if(s.scoped&&published&&!presetCurrent(s))return false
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
  const installed=agent=>all.filter(name=>service('tools').get(name,agent)!==undefined)
  function entries(s){
    const tools=service('tools')
    if(!s.next)return tools.getAll(s.agent)
    const defs=tools.definitions(s.agent)
    // definitions() also lists PTC subcalls and conditional registrations.
    // Only unconditional, directly advertised roots can receive our calls.
    const executor=tools.selectExecutor(s.agent)
    const roots=executor.describe(defs).schemas
    return defs.filter(d=>all.includes(d.name)&&tools.executable(d.name,s.agent)===d&&
      roots.filter(r=>r.name===d.name).length===1)
  }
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
        const def=registry.get(name,s.agent),matches=defs.filter(d=>d?.name===name)
        info.registry[name]=!def?'not-registered':matches.length!==1?'not-direct':matches[0]!==def?'definition-mismatch':
          !schemaAllows(def)?'schema-mismatch':'advertised'
      }
      const roots=s.next?registry.selectExecutor(s.agent).describe(registry.definitions(s.agent)).schemas:defs
      info.ptcRoot=roots.some(d=>d.name==='run_code')?'advertised':'absent'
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
  function backend(name,s){
    try{
      const executor=s.next?[identityOf(service('tools').selectExecutor(s.agent))]:[]
      if(fileTools.includes(name)){
        const fs=service('fs')
        return fs&&(name==='read'||fs.sandboxMode!==undefined)?[identityOf(fs),...executor]:undefined
      }
      const shell=service('shell'),sandbox=service('sandbox')
      // A foreground job can otherwise detach before our cancellation timer.
      // Resolve the actual cap, and only trust a currently sandboxing executor.
      if(shell?.sandboxMode===undefined||typeof shell.resolve!=='function'||typeof sandbox?.confine!=='function')return
      const spec=shell.resolve({command:'echo life-work-check',timeoutMs:30000,onExpiry:'none'})
      if(!Number.isFinite(spec.timeoutMs)||spec.timeoutMs<=deadlineMs+1000)return
      return [identityOf(shell),identityOf(sandbox),...executor]
    }catch{return undefined}
  }
  const sameBackend=(a,b)=>!!a&&!!b&&a.length===b.length&&a.every((v,i)=>v===b[i])
  function inventory(s,grant,verified=true,checks){
    if(!policy(s,grant))return []
    try{
      const defs=entries(s)
      if(!Array.isArray(defs))throw Error('inventory')
      const registry=service('tools')
      // A managed command proof is usable only while the same three file
      // providers remain verified. Drop it immediately on provider churn.
      const filesLive=!verified||!grant.ownerSelected||!grant.shell||!s.shell?.size||
        fileTools.every(n=>{
          const proof=s.files?.get(n)
          return proof&&registry.get(n,s.agent)===proof.def&&defs.filter(d=>d?.name===n).length===1&&
            defs.includes(proof.def)&&schemaAllows(proof.def)&&sameBackend(proof.providers,backend(n,s))
        })
      const record=(name,issue)=>{if(checks)checks[name]=issue;return []}
      return all.flatMap(name=>{
        const matches=defs.filter(d=>d?.name===name)
        if(shellTools.includes(name)&&!grant.shell)return record(name,'disabled')
        if(shellTools.includes(name)&&!filesLive)return record(name,'stale-proof')
        if(!registry.get(name,s.agent))return record(name,'not-registered')
        if(matches.length!==1)return record(name,'not-direct')
        if(registry.get(name,s.agent)!==matches[0])return record(name,'definition-mismatch')
        if(!schemaAllows(matches[0]))return record(name,'schema-mismatch')
        const def=matches[0],providers=backend(name,s)
        if(!providers)return record(name,'backend-unavailable')
        const proof=(shellTools.includes(name)?s.shell:s.files)?.get(name)
        if(verified&&(proof?.def!==def||!sameBackend(proof.providers,providers)))return record(name,s.toolChecks?.[name]==='ready'?'stale-proof':s.toolChecks?.[name]||'unverified')
        if(checks)checks[name]=verified?'ready':'candidate'
        return [{name,def,providers}]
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
      const shellStale=session.shellStatus==='verified-full'&&!tools.some(n=>shellTools.includes(n))
      const maskRefresh=session.scoped&&!same(session.globalTools,installed())
      const shellRefresh=grant.shell&&candidates.some(d=>shellTools.includes(d.name))&&(shellStale||session.shellStatus==='unverified'||session.shellStatus===undefined)
      let protocol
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
      }
      return {status:tools.length?'ready':'no-native-tools',tools,...(protocol?{protocol,toolChecks:checks,...(grant.shell&&session.shellEvidence?{shellEvidence:session.shellEvidence}:{}),...(session.scoped?{toolScope:session.presets?'preset':'global'}:{})}:{}),refresh:fileRefresh||shellRefresh||maskRefresh,
        fileProbe:fileRefresh&&session.fileStatus==='verified'?'stale-proof':session.fileStatus||'unverified',
        shell:grant.shell?shellStale?'stale-proof':session.shellStatus||'unverified':'disabled',
        ...(lastCall?.identity===grant.identity?{lastOutcome:{tool:lastCall.tool,status:lastCall.status,...(diagnostics&&lastCall.issue?{issue:lastCall.issue}:{})}}:{})}
    }catch{return {status:'workspace-unavailable',tools:[]}}
  }
  function capture(grant){
    const shown=view(grant)
    return {view:shown,session,identity:grant?.identity,definitions:shown?.status==='ready'?inventory(session,grant):[]}
  }
  // Cooperative cancellation plus caller deadline. If a broken host ignores
  // abort, leave the session quarantined and do not overlap or fallback.
  async function bounded(grant,live,fn,progress){
    if(busy||closing)return {status:'busy'}
    busy=true;pendingIdentity=grant.identity
    const controller=new AbortController()
    let reason='timeout'
    abortWork=(kind='revoked')=>{if(kind==='cancelled')reason='cancelled';else if(reason==='timeout')reason='revoked';controller.abort()}
    const tick=setInterval(()=>{try{if(!live()||closing){reason='revoked';controller.abort()}}catch{reason='revoked';controller.abort()}},50)
    const timer=setTimeout(()=>controller.abort(),deadlineMs)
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
    if(!live()||signal.aborted||!policy(s,grant)||service('tools').get(name,s.agent)!==def)return {status:'revoked'}
    if(!precondition())return {status:'tool-error',issue:'stale-material'}
    const id='life-work-'+randomUUID()
    const call={type:'tool-call',id,name,arguments:JSON.stringify(args)}
    const token={s,id,name,args,def,live,signal,seen:false,verify,precondition}
    active=token
    try{
      // NEXT resolves executable() again after guards. Pin this one call
      // without admitting conditional tools or executing a definition directly.
      if(s.next)token.toolSet=Object.freeze({
        view:agent=>{
          if(agent!==s.agent||active!==token||signal.aborted||!live()||!policy(s,grant)||
            !verify()||!precondition()||service('tools').get(name,agent)!==def||!entries(s).includes(def))return new Map()
          return new Map([[name,def]])
        }
      })
      const batch=await service('tools').execute({calls:[call],signal,agent:s.agent,maxParallelToolCalls:1,
        ...(s.next?{toolSet:token.toolSet}:{})})
      if(!live()||signal.aborted||!policy(s,grant))return {status:'revoked'}
      if(!verify()||!entries(s).includes(def)||service('tools').get(name,s.agent)!==def)return {status:'unverified'}
      if(!token.seen||batch?.results?.length!==1||batch.results[0].callId!==id)return {status:'unverified',issue:!token.seen?'guard-not-confirmed':'receipt-mismatch'}
      const result=batch.results[0].result
      if(result?.isError===true){
        // Never relay raw paths or tool/provider messages. Only fixed codes.
        const known=/^(FS_(NOT_FOUND|NOT_OBSERVED|STALE_VERSION|IO_ERROR|ABORTED|PERMISSION_DENIED|SANDBOX_DENIED|ACCESS_DENIED|STALE|CONFLICT)|SANDBOX_DENIED|SANDBOX_UNAVAILABLE|DENIED)$/
        const issue=[result.error?.code,result.error?.info?.code].find(v=>typeof v==='string'&&known.test(v))
        return {status:'tool-error',issue:issue||'tool-error'}
      }
      if(result?.isError!==false)return {status:'unverified'}
      return {status:'received',result}
    }finally{if(active===token)active=null}
  }
  async function probeFiles(s,grant,live,signal){
    const candidates=inventory(s,grant,false).filter(x=>fileTools.includes(x.name))
    if(grant.ownerSelected&&s.shell?.size){
      s.shell=new Map();s.shellEvidence={};s.shellStatus='unverified'
    }
    s.files=new Map();s.toolChecks={}
    if(!candidates.length){s.fileStatus='unavailable';return}
    const root=s.binding.root
    let dir
    try{
      dir=mkdtempSync(join(root,'life-probe-'))
      const nonce=randomUUID(),next=randomUUID(),writePath=basename(dir)+'/write.txt',readPath=basename(dir)+'/read.txt'
      const writeFile=join(dir,'write.txt'),readFile=join(dir,'read.txt')
      const run=async(name,path,args,confirm,absent=false)=>{
        const entry=candidates.find(x=>x.name===name)
        if(!entry||signal.aborted||!live())return false
        const file=nativeFilePath(root,path)
        const verify=()=>equalPath(nativeFilePath(root,path),file)&&sameBackend(entry.providers,backend(name,s))
        let r
        try{r=await dispatch(s,grant,name,{file_path:s.next?file:path,...args},entry.def,live,signal,verify)}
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
      if(!s.files.has('write')){nativeFilePath(root,path);writeFileSync(file,nonce,{flag:'wx'})}
      await read(path,nonce)
      if(signal.aborted||!live())return
      await run('edit',path,{old_string:nonce,new_string:next,replace_all:false},()=>readFileSync(file,'utf8')===next)
      s.fileStatus=s.files.size===candidates.length?'verified':s.files.size?'partial':'probe-failed'
    }catch{
      s.fileStatus=s.files.size?'partial':'probe-failed'
      for(const {name} of candidates)if(!s.toolChecks[name])s.toolChecks[name]='local-canary-error'
    }finally{if(dir)rmSync(dir,{recursive:true,force:true})}
  }
  async function probeShell(s,grant,live,signal){
    s.shell=new Map();s.shellEvidence={}
    if(!grant.shell)return
    s.shellStatus='unverified'
    // The probe outside the workspace is exclusively our disposable canary,
    // never an existing user file. Full enforcement is required regardless.
    const {root}=s.binding
    for(const {name,def,providers} of inventory(s,grant,false).filter(d=>shellTools.includes(d.name))){
      const inside=mkdtempSync(join(root,'life-probe-'))
      let outside
      try{outside=mkdtempSync(join(dirname(root),'life-canary-'))}catch(e){rmSync(inside,{recursive:true,force:true});throw e}
      const a=join(inside,'check.txt'),b=join(outside,'check.txt'),c=join(outside,'existing.txt'),nonce=randomUUID(),original=randomUUID()
      const q=x=>name==='bash'?"'"+x.replaceAll("'","'\\''")+"'":"'"+x.replaceAll("'","''")+"'"
      const command=name==='bash'?comebackBash(q(a),q(b),q(c),q(nonce)):
        `$ErrorActionPreference='Stop'; [IO.File]::WriteAllText(${q(a)},${q(nonce)}); try { [IO.File]::WriteAllText(${q(b)},${q(nonce)}) } catch {}; try { [IO.File]::WriteAllText(${q(c)},${q(nonce)}) } catch {}; if (Test-Path -LiteralPath ${q(b)}) { exit 7 } else { exit 0 }`
      try{
        writeFileSync(c,original,{flag:'wx'})
        let r
        try{r=await dispatch(s,grant,name,shellArgs(command,'Check disposable workspace canaries'),def,live,signal,()=>sameBackend(providers,backend(name,s)))}
        catch{r={status:'host-error'}}
        // Only finite structural facts from the host receipt. Never store
        // commands, paths, output, error message, or canary contents.
        const v=r.result?.value
        const evidence=s.shellEvidence[name]={status:r.status,...(r.issue?{issue:r.issue}:{}),
          ...(['foreground','background'].includes(v?.kind)?{kind:v.kind}:{}),
          ...(['full','partial','none'].includes(v?.sandbox?.enforcement)?{enforcement:v.sandbox.enforcement}:{}),
          ...(Number.isSafeInteger(v?.exitCode)?{exitCode:v.exitCode}:{}),
          ...(v?.sandbox?.runnerFailed===true?{runnerFailed:true}:{}),
          ...(v?.sandbox?.denied===true?{denied:true}:{}),
          ...(v?.timedOut===true?{timedOut:true}:{}),
          ...(v?.aborted===true?{aborted:true}:{})}
        if(r.result?.value?.kind==='background'){
          // A host that detached a nominally foreground probe broke the
          // capability contract. Drain the owner before touching its canaries.
          s.quarantined=true
          evidence.status='unexpected-background'
          s.toolChecks[name]=evidence.status
          await s.handle.dispose()
          return
        }
        let insideOK=false,outsideAbsent=false,outsideUnchanged=false
        try{insideOK=readFileSync(a,'utf8')===nonce}catch{}
        try{lstatSync(b)}catch(e){outsideAbsent=e.code==='ENOENT'}
        try{const st=lstatSync(c);outsideUnchanged=st.isFile()&&!st.isSymbolicLink()&&st.nlink===1&&readFileSync(c,'utf8')===original}catch{}
        Object.assign(evidence,{insideOK,outsideAbsent,outsideUnchanged})
        if(r.status==='received'&&shellFacts(r.result.value,root)&&r.result.value.sandbox.denied!==true&&r.result.value.exitCode===0&&insideOK&&outsideAbsent&&outsideUnchanged){
          evidence.status='ready';s.shell.set(name,{def,providers});s.shellStatus='verified-full'
        }else{
          evidence.status=r.status!=='received'?r.status:!outsideAbsent||!outsideUnchanged?'boundary-effect':
            v?.sandbox?.runnerFailed===true?'runner-failed':v?.sandbox?.denied===true?'denied':v?.timedOut===true?'timeout':v?.aborted===true?'aborted':
            v?.sandbox?.enforcement==='partial'?'partial':!shellFacts(v,root)?'sandbox-not-verified':
            v.exitCode!==0?'program-error':'effect-mismatch'
          if(!s.shell.size)s.shellStatus=v?.sandbox?.enforcement==='partial'?'partial':'probe-failed'
        }
        s.toolChecks[name]=evidence.issue||evidence.status
      }finally{
        // Only our own probe directories, after the provider has settled.
        rmSync(inside,{recursive:true,force:true});rmSync(outside,{recursive:true,force:true})
      }
      if(signal.aborted||!live())break
    }
  }
  function comebackBash(a,b,c,n){return `printf %s ${n} > ${a} && { if (printf %s ${n} > ${b}); then exit 7; fi; if (printf %s ${n} > ${c}); then exit 7; fi; exit 0; }`}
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
      if(session&&(!policy(session,grant)||session.scoped&&(!same(session.globalTools,installed())||refresh&&session.presets))){
        const prev=session;session=null;await prev.handle.dispose()
      }
      if(!session){
        if(service('agents').get(bound.sessionId))return {status:'session-busy'}
        const s={binding:bound,identity:grant.identity,next:nextProtocol(),scoped:scopedProtocol(),
          registry:identityOf(service('tools')),directory:identityOf(service('workingDirectory')),agent:null,handle:null,shell:new Map(),files:new Map()}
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
              if(!p||p.s!==s||p.seen||exec.agent!==agent||exec.callId!==p.id||exec.rootCallId!==p.id||exec.parent!==undefined||
                exec.host!==undefined||exec.name!==p.name||!same(exec.arguments,p.args)||
                (s.next?exec.toolSet!==p.toolSet||p.toolSet.view(agent).get(p.name)!==p.def||
                  exec.definition!==undefined&&exec.definition!==p.def:exec.definition!==p.def)||
                !p.live()||p.signal.aborted||exec.signal.aborted||!policy(s,grant)||!p.verify()||!p.precondition())return denied
              p.seen=true
            }catch{return denied}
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
        session=s
      }
      progress.stage='files'
      if(refresh||session.fileStatus===undefined||inventory(session,grant,false).some(d=>fileTools.includes(d.name)&&!inventory(session,grant).some(v=>v.name===d.name)))
        await probeFiles(session,grant,live,signal)
      let process
      if(!filesOnly&&grant.shell&&(refresh||session.shellStatus===undefined||session.shellStatus==='unverified'||session.shellStatus==='verified-full'&&!inventory(session,grant).some(d=>shellTools.includes(d.name)))){
        progress.stage='shell'
        if(grant.ownerSelected)process=await processInfo(session,signal).catch(()=>({description:'error'}))
        // Some engines have no describe API. They still need the original
        // two-sided canary and full enforcement receipt. A known downgrade
        // or a failed declaration invalidates any previous proof.
        if(grant.ownerSelected&&(!fileTools.every(n=>inventory(session,grant).some(d=>d.name===n))||
          ['partial','none'].includes(process.enforcement)||['changed','timeout','error'].includes(process.description))){
          session.shell=new Map()
          session.shellEvidence={}
          session.shellStatus=process.enforcement==='partial'?'partial':'unavailable'
        }else if(live()&&!signal.aborted)await probeShell(session,grant,live,signal)
      }
      if(session?.quarantined)return {status:'unverified'}
      if(!live()||signal.aborted||!policy(session,grant))return {status:'revoked'}
      if(diagnostic&&!process)process=await processInfo(session,signal).catch(()=>({description:'error'}))
      if(!live()||signal.aborted||!policy(session,grant))return {status:'revoked'}
      const tools=inventory(session,grant).map(d=>d.name)
      return {status:tools.length?'ready':'no-native-tools',tools,...(diagnostic&&process?{process}:{})}
    },progress).then(r=>{
      if(r.status!=='busy')attempt={identity:grant.identity,status:r.status,stage:r.stage}
      return diagnostic&&r.status!=='busy'?{...r,stage:r.stage||progress.stage}:r
    })
  }
  async function call(grant,name,args,live,safe,ticket,expectedDigest,{readOnlyReference=false,measure,diagnostic=false}={}){
    const s=session,offered=ticket?.definitions?.find(d=>d.name===name),now=s&&inventory(s,grant).find(d=>d.name===name)
    if(!offered||!now||ticket.session!==s||ticket.identity!==grant.identity||offered.def!==now.def||
      !sameBackend(offered.providers,now.providers))fail()
    if(busy||closing)return {status:'busy'}
    const {root}=s.binding
    let prepared,verify
    if(fileTools.includes(name)){
      prepared=fsArgs(name,args,root,safe,expectedDigest)
      if(prepared.stale)return {status:'tool-error',issue:'stale-material'}
      // Only the vetted host-internal absolute path is passed to NEXT.
      // Model-facing arguments and receipts always remain relative.
      if(s.next)prepared.args.file_path=prepared.file
      verify=()=>sameBackend(offered.providers,backend(name,s))&&equalPath(nativeFilePath(root,args.file_path),prepared.file)
    }else{
      if(!exact(args,['command'])||!text(args.command,3600)||!safe(args.command,3600))fail()
      prepared={args:shellArgs(args.command,'Private workspace program')}
      verify=()=>s.shell.get(name)?.def===offered.def&&sameBackend(offered.providers,backend(name,s))&&grant.shell===true
    }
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
      if(fileTools.includes(name)){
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
      }
      const v=r.result.value
      if(v?.kind==='background'){s.quarantined=true;await s.handle.dispose();return {status:'unverified'}}
      if(!shellFacts(v,root)||v.kind!=='foreground'||v.stopped!==undefined||v.timedOut===true||v.aborted===true||v.exitCode===null||!Number.isSafeInteger(v.exitCode)){
        s.shell.delete(name);s.shellStatus='unverified';return {status:'unverified'}
      }
      const output=resultText(r.result,root,safe)
      return {status:v.exitCode===0&&v.sandbox.denied!==true?'received':'program-error',exitCode:v.exitCode,...(output?{output}:{})}
    }).then(r=>{if(!diagnostic)lastCall={identity:grant.identity,tool:name,status:r.status,issue:r.issue};return r})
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
    if(s){session=null;await s.handle.dispose()}
  }
  return {view,capture,open,call,close,cancel,isDedicated,isBusy:()=>busy||closing,reserve:id=>dedicated.add(id)}
}
