// Host chooses the executable. Program text travels over stdin, never argv.
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {spawn} from 'node:child_process'

export function pythonBackend(){
  const mode=process.env.DAFEIYU_PROGRAM_RUNNER
  if(mode==='linux'&&process.platform==='linux'&&process.getuid()!==0)return {mode,exe:'/usr/bin/python3',args:[],env:{}}
  if(mode==='wsl'&&process.platform==='win32'){
    const {SystemRoot,DAFEIYU_WSL_DISTRO:distro}=process.env
    if(SystemRoot&&/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,80}$/.test(distro||''))return {
      mode,exe:join(SystemRoot,'System32','wsl.exe'),env:{SystemRoot},
      args:['--distribution',distro,'--cd','/','--exec','/usr/bin/env','-i','/usr/bin/python3']}
  }
}

export async function runPython(code,files,live){
  const backend=pythonBackend()
  if(!backend)return {status:'offline'}
  const {exe,args,env}=backend
  const driver=readFileSync(new URL('./study-python.py',import.meta.url),'utf8').replaceAll('\r\n','\n')
  const input=Buffer.from(JSON.stringify({code,files}))
  if(input.length>32000)return {status:'limit'}
  if(!live())throw Error('revoked')
  return new Promise(resolve=>{
    const child=spawn(exe,[...args,'-I','-S','-B','-X','utf8','-c',driver],
      {windowsHide:true,env,cwd:process.platform==='win32'?env.SystemRoot:'/',stdio:['pipe','pipe','pipe']})
    let failure,bytes=0
    const out=[],err=[]
    const stop=reason=>{failure??=reason;child.kill('SIGKILL')}
    const timer=setTimeout(()=>stop('limit'),10000)
    const watch=setInterval(()=>{try{if(!live())stop('revoked')}catch{stop('revoked')}},250)
    child.on('error',()=>{failure??='offline'})
    child.stdin.on('error',()=>{})
    for(const [stream,parts] of [[child.stdout,out],[child.stderr,err]]){
      stream.on('error',()=>stop('offline'))
      stream.on('data',chunk=>{
        bytes+=chunk.length
        if(bytes>16384)stop('limit')
        else parts.push(chunk)
      })
    }
    child.on('close',(exit,signal)=>{
      clearTimeout(timer);clearInterval(watch)
      let detail
      try{detail=new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(err)).replaceAll('\r\n','\n')}
      catch{return resolve({status:'invalid-output'})}
      if(failure||!detail.startsWith('ready\n'))return resolve({status:failure||'offline'})
      if(signal)return resolve({status:signal==='SIGKILL'||signal==='SIGALRM'?'limit':'error'})
      const attached=detail.startsWith('ready\nfiles:')
      if(exit!==0||detail!=='ready\n'&&!attached){
        const hint=/^ready\n((?:[A-Za-z]{1,32}Error|Exception):\d{1,5})$/.exec(detail)?.[1]
        return resolve({status:'error',...(hint?{hint}:{})})
      }
      try{
        const output=new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(out)).replaceAll('\r\n','\n').replace(/\n$/,'')
        resolve({status:'ran',output,...(attached?{outputs:JSON.parse(detail.slice('ready\nfiles:'.length))}:{})})
      }catch{resolve({status:'invalid-output'})}
    })
    child.stdin.end(input)
  })
}
