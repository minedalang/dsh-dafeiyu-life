// Only data crosses this boundary. The guest receives no host paths, Agent or provider handles.
// The language interpreters, not worker_threads, establish the guest namespace.
export async function runStudyShell({command,files=[],save},signal){
  if(signal.aborted)return {status:'cancelled'}
  let worker,stop
  try{
    const {Worker}=await import('node:worker_threads')
    if(signal.aborted)return {status:'cancelled'}
    worker=new Worker(new URL('./study-shell-worker.mjs',import.meta.url),{
      workerData:{command,files,save},env:{},execArgv:[],stdin:false,stdout:true,stderr:true,
      resourceLimits:{maxOldGenerationSizeMb:64,maxYoungGenerationSizeMb:8,stackSizeMb:3}
    })
    worker.stdout.resume();worker.stderr.resume()
    return await new Promise(resolve=>{
      const failed=()=>resolve({status:'host-error'})
      stop=()=>resolve({status:'cancelled'})
      worker.once('error',failed)
      worker.once('exit',failed)
      worker.once('message',r=>{
        if(!Number.isSafeInteger(r?.exitCode)||typeof r.output!=='string'||r.output.length>1500||
          r.saved!==undefined&&(typeof r.saved!=='string'||r.saved.length>6000||!save||r.exitCode!==0))return failed()
        if(r.exitCode===0&&save&&r.saved===undefined)return resolve({status:'tool-error'})
        resolve({status:r.exitCode===0?'received':'program-error',exitCode:r.exitCode,output:r.output,saved:r.saved})
      })
      signal.addEventListener('abort',stop,{once:true})
      if(signal.aborted)stop()
    })
  }catch{return {status:'host-error'}}
  finally{
    if(stop)signal.removeEventListener('abort',stop)
    if(worker)await worker.terminate()
  }
}

export async function checkStudyShell(signal){
  const required="test ! -e /etc/passwd && test ! -e /proc/self/environ && test -z \"$PATH_FROM_HOST\" && cat sample | lua -e 'print(tonumber(stdin)*3)' > proof && cat proof"
  // Both checks use fixed samples in one disposable worker. Do not pay
  // a second cold start or let optional JS mask a failed Lua or file test.
  const js=typeof WebAssembly==='object'
  const command=js?required+" && if js -e 'print(6*7)' > optional 2>/dev/null; then cat optional; else echo unavailable; fi":required
  const r=await runStudyShell({command,files:[['sample','14']],save:'proof'},signal)
  if(r.status!=='received'||r.saved?.trim()!=='42')return
  const [lua,optional,...unexpected]=r.output.trim().split('\n')
  if(lua!=='42'||unexpected.length)return
  return js&&optional==='42'?['bash','lua','js']:['bash','lua']
}
