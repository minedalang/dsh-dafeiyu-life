// Local owner maintenance only. Limit work, yield during traversal and never
// dereference links or treat estimates as a complete migration manifest.
import {opendir,lstat,mkdir,open} from 'node:fs/promises'
import {constants} from 'node:fs'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {validateLocalDataPath} from './storage-location.mjs'

const check=v=>{if(!v)throw Error('workspace-copy-unverified')}
async function scan(root,{to,verify=false,live=()=>true,until}={}){
  const result={files:0,bytes:0,partial:false,skipped:0}
  const manifest=[],queue=['']
  let items=0
  while(queue.length){
    const rel=queue.pop()
    const dir=validateLocalDataPath(join(root,rel))
    for await(const entry of await opendir(dir)){
      if(++items>2000||Date.now()>until){
        check(!verify)
        return {...result,partial:true}
      }
      const name=join(rel,entry.name),file=join(root,name)
      validateLocalDataPath(dir)
      const s=await lstat(file)
      if(s.isSymbolicLink()||!(s.isDirectory()||s.isFile()&&s.nlink===1)){
        check(!verify)
        result.skipped++
        continue
      }
      if(verify){
        check(live()&&entry.name===entry.name.trim()&&!/[\\:\x00-\x1f]/.test(entry.name)&&!entry.name.endsWith('.'))
        if(to)validateLocalDataPath(join(to,rel))
      }
      if(s.isDirectory()){
        if(to)await mkdir(join(to,name),{mode:0o700})
        queue.push(name)
        if(verify)manifest.push([name,'dir'])
        continue
      }
      result.files++
      result.bytes+=s.size
      if(!verify)continue
      check(result.bytes<=32*1024*1024)
      const fd=await open(file,constants.O_RDONLY|(constants.O_NOFOLLOW||0)|(constants.O_NONBLOCK||0))
      let bytes
      try{
        const before=await fd.stat()
        check(before.isFile()&&before.nlink===1&&before.ino===s.ino&&before.dev===s.dev&&before.size===s.size)
        bytes=Buffer.alloc(s.size)
        let offset=0
        while(offset<s.size){
          const {bytesRead}=await fd.read(bytes,offset,s.size-offset,offset)
          check(bytesRead>0)
          offset+=bytesRead
        }
        const after=await fd.stat()
        check(after.size===s.size&&after.mtimeMs===s.mtimeMs)
      }finally{await fd.close()}
      if(to){
        check(live())
        validateLocalDataPath(join(to,rel))
        const dest=await open(join(to,name),'wx',0o600)
        try{await dest.writeFile(bytes);await dest.sync()}finally{await dest.close()}
      }
      manifest.push([name,createHash('sha256').update(bytes).digest('hex')])
    }
  }
  return verify?JSON.stringify(manifest.map(v=>JSON.stringify(v)).sort()):result
}
export const workspaceUsage=root=>scan(root,{until:Date.now()+2000})
export async function checkCopySource(source,live){
  await scan(source,{live,verify:true,until:Date.now()+10000})
}
export async function copyWorkspace(source,to,live){
  const opts={verify:true,live,until:Date.now()+30000}
  const manifest=await scan(source,{...opts,to})
  check(await scan(to,opts)===manifest&&await scan(source,opts)===manifest&&live())
}
