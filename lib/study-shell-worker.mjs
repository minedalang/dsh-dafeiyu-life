// Disposable virtual filesystem. Never mount an overlay, inherit a host directory,
// load a guest module in Node, or forward a guest-selected path to the parent.
import {streamCommands} from './study-shell-data.mjs'
import {workerData,parentPort} from 'node:worker_threads'
import {Bash,InMemoryFs} from '../vendor/study-runtime/shell.mjs'
import {lua,aux,base,table,math,strings,utf8,bytes,string} from '../vendor/study-runtime/lua.mjs'
const cap=65536
function runLua(source,input,argv){
  const L=aux.luaL_newstate()
  let out=''
  try{
    for(const [name,open] of [['_G',base],['table',table],['math',math],['string',strings],['utf8',utf8]]){
      aux.luaL_requiref(L,bytes(name),open,1);lua.lua_pop(L,1)
    }
    for(const name of ['load','loadfile','dofile','collectgarbage']){
      lua.lua_pushnil(L);lua.lua_setglobal(L,bytes(name))
    }
    lua.lua_pushstring(L,bytes(input));lua.lua_setglobal(L,bytes('stdin'))
    // Copy values, never provide a resolver or a handle back into the worker.
    lua.lua_createtable(L,argv.length,0)
    for(const [i,v] of argv.entries()){
      lua.lua_pushstring(L,bytes(v));lua.lua_rawseti(L,-2,i+1)
    }
    lua.lua_setglobal(L,bytes('arg'))
    lua.lua_createtable(L,0,workerData.files.length)
    for(const [key,v] of workerData.files){
      lua.lua_pushstring(L,bytes(v));lua.lua_setfield(L,-2,bytes(key))
    }
    lua.lua_setglobal(L,bytes('files'))
    lua.lua_pushcfunction(L,state=>{
      const n=lua.lua_gettop(state)
      for(let i=1;i<=n;i++){
        const s=aux.luaL_tolstring(state,i)
        if(s.length+out.length>cap)return aux.luaL_error(state,bytes('output limit'))
        out+=(i===1?'':'\t')+string(s)
        lua.lua_pop(state,1)
      }
      if(out.length>=cap)return aux.luaL_error(state,bytes('output limit'))
      out+='\n'
      return 0
    })
    lua.lua_setglobal(L,bytes('print'))
    const code=bytes(source)
    if(aux.luaL_loadbufferx(L,code,code.length,bytes('@program'),bytes('t'))!==lua.LUA_OK||
      lua.lua_pcall(L,0,0,0)!==lua.LUA_OK){
      const message=lua.lua_tostring(L,-1)
      return {exitCode:1,stdout:out,stderr:message?string(message.subarray(0,1024)):'Lua error'}
    }
    return {exitCode:0,stdout:out,stderr:''}
  }finally{lua.lua_close(L)}
}
let engine
async function runJS(source,input,argv){
  engine??=await (await import('../vendor/study-runtime/js.mjs')).createEngine()
  const vm=engine.newContext()
  const until=Date.now()+2500
  vm.runtime.setMemoryLimit(16*1024*1024)
  vm.runtime.setMaxStackSize(512*1024)
  vm.runtime.setInterruptHandler(()=>Date.now()>until)
  try{
    // Convert to text inside the guest. No callbacks or host objects enter it.
    const data=JSON.stringify({argv,files:Object.fromEntries(workerData.files)})
    const init=vm.evalCode('Object.assign(globalThis,JSON.parse('+JSON.stringify(data)+'));let __out=""; const stdin='+JSON.stringify(input)+';function print(...a){const line=a.join(" ")+"\\n";if(__out.length+line.length>65536)throw Error("output limit");__out+=line}const console={log:print};')
    vm.unwrapResult(init).dispose()
    const result=vm.evalCode(source,'program.js',{type:'global'})
    if(result.error){
      const error=result.error
      try{return {exitCode:1,stdout:'',stderr:vm.getString(error).slice(0,1024)}}finally{error.dispose()}
    }
    result.value.dispose()
    const value=vm.unwrapResult(vm.evalCode('typeof __out==="string"?__out.slice(0,65536):""'))
    try{return {exitCode:0,stdout:vm.getString(value),stderr:''}}finally{value.dispose()}
  }finally{vm.dispose()}
}
const language=(name,run)=>({name,async execute(args,ctx){
  try{
    const inline=args[0]==='-e'
    if(args.length<(inline?2:1))throw Error()
    const argv=args.slice(inline?2:1)
    if(argv.reduce((n,v)=>n+v.length+1,0)>cap)throw Error()
    const code=inline?args[1]:await ctx.fs.readFile(ctx.fs.resolvePath(ctx.cwd,args[0]))
    if(code.length>cap||ctx.stdin.length>cap)throw Error()
    return await run(code,ctx.stdin,argv)
  }catch{return {exitCode:1,stdout:'',stderr:name+': program unavailable or limit exceeded'}}
}})
async function main({command,files,save}){
  const fs=new InMemoryFs({}, {maxTotalBytes:4*1024*1024})
  await fs.mkdir('/work',{recursive:true})
  for(const [name,text] of files){
    const path='/work/'+name
    await fs.mkdir(path.slice(0,path.lastIndexOf('/')),{recursive:true})
    await fs.writeFile(path,text)
  }
  const customCommands=[language('lua',runLua),...streamCommands(cap)]
  if(typeof WebAssembly==='object')customCommands.push(language('js',runJS))
  const shell=new Bash({cwd:'/work',fs,env:{HOME:'/work'},customCommands,
    executionLimitProfile:'hardened',executionLimits:{maxExecutionTimeMs:5000,maxSourceBytes:cap,
      maxOutputSize:cap,maxStringLength:cap,maxLiveBytes:8*1024*1024,maxArrayElements:cap,
      maxInputBytes:4*1024*1024,maxFileSystemBytes:4*1024*1024,maxCommandCount:10000}})
  const {exitCode,stdout,stderr}=await shell.exec(command)
  // A long progress log must not displace the compiler/runtime error.
  const streams=exitCode===0?[stdout,stderr]:[stderr,stdout]
  const output=streams.filter(Boolean).join('\n').replaceAll('\r','').trim().slice(0,1500).toWellFormed()
  let saved
  if(exitCode===0&&save){
    const path='/work/'+save
    try{
      const stat=await fs.lstat(path)
      if(stat.isFile&&!stat.isSymbolicLink&&stat.size<=24000&&await fs.realpath(path)===path){
        const raw=await fs.readFileBuffer(path)
        saved=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(raw)
      }
    }catch{/* no export */}
  }
  return {exitCode,output,saved}
}
main(workerData).then(result=>parentPort.postMessage(result)).catch(()=>parentPort.postMessage(null))
