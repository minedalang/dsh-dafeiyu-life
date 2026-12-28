// Owner diagnostics only. The unscoped registry is not a substitute for
// a missing Agent. Never return tool definitions or dispatch a tool here.
export function inspectStudyHost(host){
  const unknown={status:'unknown'}
  try{
    const agent=host.agent()
    if(!agent||typeof agent!=='object')return {status:'offline'}
    const entries=host.entries(agent)
    if(!Array.isArray(entries)){
      // Some hosts expose an async inventory. The synchronous owner snapshot
      // cannot bind a later response to this Agent or let a rejection escape.
      if(entries instanceof Promise)void entries.catch(()=>{})
      return unknown
    }
    const names=new Set()
    for(const entry of entries){
      // Reading a dynamic accessor could run extension code during inspection.
      const name=entry&&Object.getOwnPropertyDescriptor(entry,'name')?.value
      if(typeof name!=='string'||(!name||name!==name.trim())||names.has(name))return unknown
      names.add(name)
    }
    if(host.agent()!==agent)return unknown
    return {status:'observed',count:names.size,skill:names.has('skill'),program:names.has('run_code')}
  }catch{return unknown}
}
