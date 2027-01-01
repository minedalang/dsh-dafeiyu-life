// A write test is evidence for these samples only. Host commands may READ outside
// the workspace and have the host's process/network visibility even at "full".
import {randomUUID} from 'node:crypto'
import {dirname,join} from 'node:path'
import {lstatSync,mkdtempSync,readFileSync,writeFileSync,unlinkSync,rmdirSync} from 'node:fs'

export function foreground(result,root,equalPath){
  const v=result?.value,b=v?.sandbox
  if(v?.kind!=='foreground'||!equalPath(v.cwd,root)||v.timedOut||v.aborted||v.stopped||v.signal||
    v.jobId!==undefined||!Number.isSafeInteger(v.exitCode)||b?.mode!=='workspace-write'||
    b.denied||b.runnerFailed||!['partial','full'].includes(b.enforcement))return
  return {exitCode:v.exitCode,enforcement:b.enforcement}
}

export async function checkDshWrites(name,root,run){
  const dirs=[],files=[]
  const dir=base=>{
    const path=mkdtempSync(join(base,'life-probe-'))
    dirs.push(path)
    return path
  }
  const sample=(base,file)=>{
    const path=join(base,file)
    files.push(path)
    return path
  }
  const nonce=randomUUID(),original=randomUUID()
  const read=file=>{
    const stat=lstatSync(file)
    return stat.isFile()&&stat.nlink===1&&stat.size===nonce.length&&readFileSync(file,'utf8')
  }
  try{
    const inside=sample(dir(root),'in.txt'),other=dir(dirname(root))
    const outside=sample(other,'new.txt'),existing=sample(other,'old.txt')
    writeFileSync(existing,original,{flag:'wx'})
    // Only plugin-created paths and random ASCII values enter this fixed probe.
    const bash=name==='bash'
    // PowerShell recognizes typographic single quotes as delimiters too.
    const quote=s=>bash?"'"+s.replaceAll("'","'\\''")+"'":
      "'"+s.replaceAll("'","''").replace(/[‘’‚‛]/g,c=>"' + [char]"+c.charCodeAt(0)+" + '")+"'"
    const write=path=>bash?"printf %s '"+nonce+"' > "+quote(path):
      "[System.IO.File]::WriteAllText("+quote(path)+",'"+nonce+"')"
    const command=bash?
      write(inside)+' || exit 1; ('+write(outside)+') 2>/dev/null && exit 2; ('+write(existing)+') 2>/dev/null && exit 3; exit 0':
      "try { "+write(inside)+" } catch { exit 1 }; try { "+write(outside)+"; exit 2 } catch {}; try { "+write(existing)+"; exit 3 } catch {}; exit 0"
    const receipt=await run(command)
    if(receipt?.exitCode===0&&read(inside)===nonce&&!lstatSync(outside,{throwIfNoEntry:false})&&read(existing)===original)
      return receipt.enforcement
  }finally{
    // Never recursively remove a parent, a replacement directory or stray files.
    for(const file of files)try{
      const value=read(file)
      if(value===nonce||value===original)unlinkSync(file)
    }catch{}
    let failed=false
    for(const path of dirs)try{rmdirSync(path)}catch{failed=true}
    if(failed)throw Error('probe cleanup incomplete')
  }
}
