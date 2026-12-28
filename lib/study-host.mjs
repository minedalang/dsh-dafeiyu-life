// Owner diagnostics only. The unscoped registry is not a substitute for
// a missing Agent. Never return tool definitions or dispatch a tool here.
export function inspectStudyHost(host){
  const unknown={status:'unknown'}
  try{
    const agent=host.agent()
    if(!agent||typeof agent!=='object')return {status:'offline'}
    const entries=host.entries(agent)
    if(!Array.isArray(entries))return unknown
    const names=new Set()
    for(const entry of entries){
      const name=entry?.name
      if(typeof name!=='string'||!name.trim()||names.has(name))return unknown
      names.add(name)
    }
    if(host.agent()!==agent)return unknown
    return {status:'observed',count:names.size,skill:names.has('skill'),program:names.has('run_code')}
  }catch{return unknown}
}
