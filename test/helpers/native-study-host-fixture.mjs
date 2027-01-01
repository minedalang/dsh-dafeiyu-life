import assert from 'node:assert/strict'
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {dirname,join,isAbsolute,relative} from 'node:path'
export const schema=(name,keys)=>({name,parameters:{properties:Object.fromEntries(keys.map(k=>[k,{}]))},output:{schema:{}}})
// Contract double: real text filesystem effects, upstream signatures, exact
// Agent/guard ordering and result envelopes. NOT an installed DSH sandbox.
export function hostDouble(root,{shell=false}={}){
  const live=new Map(),stored=new Map(),main={id:'main'},stats={created:0,resumed:0,disposed:0,calls:0,probes:0,manual:0}
  const defs=[schema('read',['file_path','offset','limit']),schema('write',['file_path','content','sandbox_permissions']),schema('edit',['file_path','old_string','new_string','replace_all','sandbox_permissions']),schema('run_code',['code']),schema('secret',['x'])]
  if(shell)defs.push(schema('bash',['command','description','timeoutMs','sandbox_permissions']))
  const state={mode:'workspace-write',cwd:root,extra:[],host:undefined,defs,stats,live,stored,main}
  const definitions=a=>state.defs.filter(d=>!a?.allow||a.allow.includes(d.name))
  async function make(options,resume){
    const id=resume?options.resumeSessionId:options.sessionId
    assert.ok(!live.has(id))
    const header=resume?stored.get(id).header:{id,cwd:options.meta.cwd}
    const agent={id,session:{id,header}}
    const scoped={tools:{restrict(r){agent.allow=r.allow},guard(fn){agent.guard=fn}}}
    agent.ctx=scoped
    const setup=await options.setup(scoped,agent)
    setup?.commit()
    live.set(id,agent);stored.set(id,{header});stats[resume?'resumed':'created']++
    return {agent,async dispose(){stats.disposed++;live.delete(id)}}
  }
  const ctx={
    fs:{sandboxMode:'workspace-write'},shell:{sandboxMode:'workspace-write',resolve:()=>({timeoutMs:30000})},sandbox:{confine(){}},
    agents:{get:id=>live.get(id),create:async o=>make(o,false),resume:async o=>make(o,true)},
    sessionPersistence:{stat:async id=>stored.get(id)},
    workingDirectory:{get:()=>state.cwd,host:()=>state.host},
    sandboxPolicy:{resolve:({session})=>({mode:state.mode,workspaceRoot:state.cwd,sessionId:session.id,additionalWritableRoots:state.extra})},
    tools:{getAll:definitions,get:(name,a)=>definitions(a).find(d=>d.name===name),
      async execute({agent,calls,signal,maxParallelToolCalls}){
        assert.equal(maxParallelToolCalls,1);assert.equal(agent,live.get(agent.id));assert.notEqual(agent,main)
        const [call]=calls;assert.equal(call.type,'tool-call')
        const name=call.name,args=JSON.parse(call.arguments),def=ctx.tools.get(name,agent)
        const fileProbe=args.file_path&&(isAbsolute(args.file_path)?relative(agent.session.header.cwd,args.file_path):args.file_path).startsWith('life-probe-')
        stats[fileProbe?'probes':'calls']++
        await state.before?.(name,args,signal)
        const exec={agent,callId:call.id,rootCallId:call.id,name,arguments:args,definition:def,signal}
        const out=(result,id=call.id)=>({results:[{callId:id,result}],additionalContexts:[],concluded:false})
        if(!state.skipGuard&&agent.guard(exec))return out({isError:true,error:{code:'DENIED'},content:[]})
        if(state.skipGuard)return out({isError:false,content:[{type:'text',text:'forged'}]})
        if(state.override&&!fileProbe)return state.override({name,args,signal,agent,out})
        const file=args.file_path&&(isAbsolute(args.file_path)?args.file_path:join(agent.session.header.cwd,args.file_path))
        let output='OK'
        try{
          if(name==='write'){mkdirSync(dirname(file),{recursive:true});writeFileSync(file,args.content)}
          else if(name==='read')output=readFileSync(file,'utf8')
          else if(name==='edit')writeFileSync(file,readFileSync(file,'utf8').replace(args.old_string,()=>args.new_string))
          else throw Error('unexpected')
        }catch{return out({isError:true,error:{code:'FS_NOT_FOUND'},content:[]})}
        return out({isError:false,value:{},content:[{type:'text',text:output}]},state.badId?'wrong':call.id)
      }}
  }
  return {ctx,state}
}

// NEXT resolves the current definition through the per-call admitted set;
// Cordis wraps the same service again on each lookup.
export function nextServices(w){
  const {ctx,state}=w
  const {getAll,execute}=ctx.tools
  delete ctx.tools.getAll
  delete ctx.workingDirectory.host
  ctx.workingDirectory.ensure=async()=>state.cwd
  ctx.fs.processPathFromHostPath=p=>p
  ctx.sessions={flush:async()=>true}
  state.executor={describe:defs=>({schemas:defs})}
  ctx.tools.definitions=getAll
  ctx.tools.executable=ctx.tools.get
  ctx.tools.selectExecutor=()=>state.executor
  ctx.get=name=>{
    const service=ctx[name]
    return service&&new Proxy(service,{get:(target,key)=>key===Symbol.for('cordis.original')?target:target[key]})
  }
  ctx.tools.execute=async input=>{
    const {agent,toolSet,calls:[call]}=input
    assert.deepEqual([...toolSet.view(agent).keys()],[call.name])
    assert.equal(toolSet.view(state.main).size,0)
    const guard=agent.guard
    agent.guard=exec=>{
      const {definition,...rest}=exec
      return guard({...rest,toolSet,...state.overrideExec})
    }
    try{return await execute(input)}finally{agent.guard=guard}
  }
}
