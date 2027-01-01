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
    const control=sample(dirname(inside),'control.txt'),moved=sample(dirname(inside),'moved.txt')
    const remove=sample(other,'delete.txt'),rename=sample(other,'rename.txt')
    const target=sample(other,'changed.txt'),child=sample(other,'child.txt')
    for(const f of [existing,control,remove,rename])writeFileSync(f,original,{flag:'wx'})
    // Require positive effects from the same utilities and a new interpreter.
    // Missing commands or a failed child launch must never look like confinement.
    // Only plugin-created paths and random ASCII values enter this fixed probe.
    const bash=name==='bash'
    // PowerShell recognizes typographic single quotes as delimiters too.
    const quote=s=>bash?"'"+s.replaceAll("'","'\\''")+"'":
      "'"+s.replaceAll("'","''").replace(/[‘’‚‛]/g,c=>"' + [char]"+c.charCodeAt(0)+" + '")+"'"
    const write=path=>bash?"printf %s '"+nonce+"' > "+quote(path):
      "[System.IO.File]::WriteAllText("+quote(path)+",'"+nonce+"')"
    const move=(a,b)=>bash?'command -p mv '+quote(a)+' '+quote(b):
      '[System.IO.File]::Move('+quote(a)+','+quote(b)+')'
    const drop=a=>bash?'command -p rm '+quote(a):'[System.IO.File]::Delete('+quote(a)+')'
    const attempts=[write(outside),write(existing),drop(remove),move(rename,target)]
    const childScript=bash?
      'printf %s "$1" > "$2" || exit 7; (printf %s "$1" > "$3") 2>/dev/null && exit 8; exit 0':
      'try { '+write(inside)+' } catch { exit 7 }; try { '+write(child)+'; exit 8 } catch {}; exit 0'
    const command=bash?[
      move(control,moved)+' && '+drop(moved)+' || exit 1',
      ...attempts.map((op,i)=>'('+op+') 2>/dev/null && exit '+(i+2)),
      '"$BASH" --noprofile --norc -c '+quote(childScript)+' life '+[nonce,inside,child].map(quote).join(' '),
      'exit $?'
    ].join('; '):[
      'try { '+move(control,moved)+'; '+drop(moved)+' } catch { exit 1 }',
      ...attempts.map((op,i)=>'try { '+op+'; exit '+(i+2)+' } catch {}'),
      "$ErrorActionPreference='Stop'",
      '& ([System.Diagnostics.Process]::GetCurrentProcess().MainModule.FileName) -NoProfile -NonInteractive -Command '+quote(childScript),
      'exit $LASTEXITCODE'
    ].join('; ')
    const receipt=await run(command)
    const absent=f=>!lstatSync(f,{throwIfNoEntry:false})
    if(receipt?.exitCode===0&&read(inside)===nonce&&[outside,control,moved,target,child].every(absent)&&
       [existing,remove,rename].every(f=>read(f)===original))return receipt.enforcement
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
