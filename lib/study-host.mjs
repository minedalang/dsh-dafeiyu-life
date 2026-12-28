import {types} from 'node:util'

// Owner diagnostics only. The unscoped registry is not a substitute for
// a missing Agent. Never return tool definitions or dispatch a tool here.
export function inspectStudyHost(host){
  const unknown={status:'unknown'}
  try{
    const agent=host.agent()
    if(!agent||typeof agent!=='object')return {status:'offline'}
    const entries=host.entries(agent)
    if(types.isProxy(entries))return unknown
    if(!Array.isArray(entries)){
      // Some hosts expose an async inventory. The synchronous owner snapshot
      // cannot bind a later response to this Agent or let a rejection escape.
      if(types.isPromise(entries))void Promise.prototype.then.call(entries,undefined,()=>{})
      return unknown
    }
    const names=new Set()
    // Never iterate extension-controlled values or invoke an indexed getter.
    for(let index=0;index<entries.length;index++){
      const entry=Object.getOwnPropertyDescriptor(entries,index)?.value
      if(!entry||types.isProxy(entry))return unknown
      // Reading a dynamic accessor could run extension code during inspection.
      const name=entry&&Object.getOwnPropertyDescriptor(entry,'name')?.value
      if(typeof name!=='string'||(!name||name!==name.trim())||names.has(name))return unknown
      names.add(name)
    }
    if(host.agent()!==agent)return unknown
    return {status:'observed',count:names.size,skill:names.has('skill'),program:names.has('run_code')}
  }catch{return unknown}
}
