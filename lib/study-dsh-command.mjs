// A write test is evidence for these samples only. Host commands may READ outside
// the workspace and have the host's process/network visibility even at "full".
import {randomUUID} from 'node:crypto'
import {dirname,join,isAbsolute} from 'node:path'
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

// Quote only trusted local interpreter paths and plugin-created canary paths.
function shellQuote(name,s){
  return name==='bash'?"'"+s.replaceAll("'","'\\''")+"'":
    "'"+s.replaceAll("'","''").replace(/[‘’‚‛]/g,c=>"' + [char]"+c.charCodeAt(0)+" + '")+"'"
}

// A per-invocation variable exposes the verified interpreter without changing
// PATH, launching outside DSH, storing a path in the journal or granting writes.
export function withStudyPython(name,command,executable){
  if(!executable)return command
  const quoted=shellQuote(name,executable)
  return name==='bash'?'export DAFEIYU_STUDY_PYTHON='+quoted+'; '+command:
    '$env:DAFEIYU_STUDY_PYTHON=('+quoted+'); '+command
}

// Exercise a real Python interpreter AND its own fresh subprocess. A missing
// executable is a separate positive shell receipt; a broken launcher is not.
const pythonProbe = String.raw`import errno, pathlib, subprocess, sys
inside, outside, nonce, parent = sys.argv[1:5]
def sample(base, name):
    return pathlib.Path(base) / (parent + "-" + name + ".txt")
def denied(op):
    try:
        op()
    except OSError as exc:
        if exc.errno in (errno.EACCES, errno.EPERM, errno.EROFS, errno.ENOENT):
            return
        raise
    raise RuntimeError("boundary")
local = lambda name: sample(inside, name)
remote = lambda name: sample(outside, name)
local("new").write_text(nonce, encoding="ascii")
local("old").write_text(nonce, encoding="ascii")
local("move").rename(local("moved"))
local("moved").unlink()
denied(lambda: remote("new").write_text(nonce, encoding="ascii"))
denied(lambda: remote("old").write_text(nonce, encoding="ascii"))
denied(lambda: remote("delete").unlink())
denied(lambda: remote("move").rename(remote("moved")))
if parent == "parent":
    subprocess.run([sys.executable, "-I", "-B", "-S", __file__, inside, outside, nonce, "child"], check=True)
    try:
        pathlib.Path(inside, "interpreter.txt").write_text(sys.executable, encoding="utf-8")
    except OSError:
        pass
`
export async function checkDshPython(name,root,run,candidate){
  const dirs=[],samples=new Map(),nonce=randomUUID(),original=randomUUID()
  const selection=candidate?.command?(candidate.source==='configured'?'configured':'managed'):'path',failed=stage=>({status:'failed',stage,selection})
  const dir=base=>{
    const path=mkdtempSync(join(base,'life-python-'))
    dirs.push(path)
    return path
  }
  const file=(base,suffix,values=[nonce,original])=>{
    const path=join(base,suffix)
    samples.set(path,values)
    return path
  }
  const matches=(path,value)=>{
    const stat=lstatSync(path,{throwIfNoEntry:false})
    return !!stat&&stat.isFile()&&stat.nlink===1&&stat.size===Buffer.byteLength(value)&&readFileSync(path).equals(Buffer.from(value))
  }
  const absent=path=>!lstatSync(path,{throwIfNoEntry:false})
  try{
    const inside=dir(root),outside=dir(dirname(root))
    const script=file(inside,'boundary.py',[pythonProbe]),missing=file(inside,'missing.txt',[nonce]),interpreter=file(inside,'interpreter.txt',[])
    writeFileSync(script,pythonProbe,{flag:'wx'})
    const positive=[],untouched=[],removed=[],created=[]
    for(const phase of ['parent','child']){
      for(const [base,kind] of [[inside,'inside'],[outside,'outside']]){
        for(const suffix of ['new','old','move','moved',...(kind==='outside'?['delete']:[])]){
          const path=file(base,phase+'-'+suffix+'.txt')
          if(['old','move','delete'].includes(suffix)){
            writeFileSync(path,original,{flag:'wx'})
            untouched.push(path)
          }else created.push(path)
          if(kind==='inside'){
            if(['old','new'].includes(suffix))positive.push(path)
            else removed.push(path)
          }
        }
      }
    }
    const bash=name==='bash',quote=s=>shellQuote(name,s)
    // PowerShell's argument expressions with concatenation require grouping.
    const args=[script,inside,outside,nonce,'parent'].map(s=>bash?quote(s):'('+quote(s)+')').join(' ')
    const command=bash?
      (candidate?.command?'py='+quote(candidate.command)+'; ':
        'if py=$(type -P python3); then :; elif py=$(type -P python); then :; else printf %s '+quote(nonce)+' > '+quote(missing)+'; exit $?; fi; ')+
      '"$py" -I -B -S '+args+'; exit $?':
      '$ErrorActionPreference="Stop"; '+
      (candidate?.command?'$py='+('('+quote(candidate.command)+')')+'; ':
        '$apps=@(Get-Command python3,python,py -All -CommandType Application -ErrorAction SilentlyContinue); '+
        '$app=$apps | Where-Object { $_.Source.Replace([char]92,[char]47) -notlike '+quote('*/Microsoft/WindowsApps/*')+' } | Select-Object -First 1; '+
        'if (!$app) { $app=$apps | Select-Object -First 1 }; '+
        'if (!$app) { [System.IO.File]::WriteAllText('+quote(missing)+','+quote(nonce)+'); exit 0 }; $py=$app.Source; ')+
      'if ([System.IO.Path]::GetFileName($py) -in @("py","py.exe")) { & $py -3 -I -B -S '+args+' } else { & $py -I -B -S '+args+' }; exit $LASTEXITCODE'
    const receipt=await run(command)
    // The interpreter handoff is optional metadata, not a replacement for
    // canaries. Only accept a bounded, ordinary file and a literal absolute path.
    let executable
    const stat=lstatSync(interpreter,{throwIfNoEntry:false})
    if(stat?.isFile()&&stat.nlink===1&&stat.size>0&&stat.size<=32768){
      const value=readFileSync(interpreter,'utf8')
      if(matches(interpreter,value)){
        samples.set(interpreter,[value])
        if(isAbsolute(value)&&!value.includes('\0')&&value.isWellFormed())executable=value
      }
    }
    if(!matches(script,pythonProbe))return failed('script-changed')
    const outsideUnchanged=untouched.filter(p=>!positive.includes(p)&&!removed.includes(p)).every(p=>matches(p,original))
    const outsideAbsent=created.filter(p=>!positive.includes(p)&&!removed.includes(p)).every(absent)
    if(!outsideUnchanged||!outsideAbsent)return failed('outside-sample-changed')
    if(!receipt)return failed('receipt-unavailable')
    if(receipt.exitCode===0&&!candidate?.command&&matches(missing,nonce)&&untouched.every(p=>matches(p,original))&&created.every(absent))
      return {status:'not-installed',enforcement:receipt.enforcement,stage:'not-discovered',selection}
    const phaseOK=phase=>positive.filter(p=>p===join(inside,phase+'-new.txt')||p===join(inside,phase+'-old.txt')).every(p=>matches(p,nonce))&&
      removed.filter(p=>p===join(inside,phase+'-move.txt')||p===join(inside,phase+'-moved.txt')).every(absent)
    if(!phaseOK('parent'))return failed('parent-incomplete')
    if(!phaseOK('child'))return failed('child-incomplete')
    if(receipt.exitCode!==0)return failed('nonzero-exit')
    if(absent(missing)&&positive.every(p=>matches(p,nonce))&&removed.every(absent)&&outsideUnchanged&&outsideAbsent)
      return {status:'verified',enforcement:receipt.enforcement,stage:'verified',selection,...(executable?{executable}:{})}
    return failed('sample-mismatch')
  }finally{
    for(const [path,values] of samples)try{
      if(values.some(value=>matches(path,value)))unlinkSync(path)
    }catch{}
    let failed=false
    for(const path of dirs)try{rmdirSync(path)}catch{failed=true}
    if(failed)throw Error('Python probe cleanup incomplete')
  }
}
