import {createHash} from 'node:crypto'
import {lstatSync,mkdtempSync,readFileSync,rmdirSync,unlinkSync} from 'node:fs'
import {dirname,join} from 'node:path'
import {validateLocalDataPath} from './storage-location.mjs'

const check=(v,code='unverified')=>{if(!v)throw Error(code)}
const digest=b=>createHash('sha256').update(b).digest('hex')
function identity(dir){
  const s=lstatSync(dir,{bigint:true})
  check(s.isDirectory()&&!s.isSymbolicLink()&&s.ino>0n)
  return [s.dev,s.ino,s.birthtimeNs].join('/')
}
// Only known, unmodified diagnostic objects may be unlinked. Do not use a
// recursive removal on directories shared with another tool or local editor.
export function scratch(parent,prefix){
  const root=mkdtempSync(join(validateLocalDataPath(parent),prefix)),key=identity(root)
  const files=new Map()
  function current(){
    try{return validateLocalDataPath(root)===root&&identity(root)===key}catch{return false}
  }
  function remove(){
    check(current())
    const dirs=new Set([root])
    for(const [file,hashes] of files){
      for(let p=dirname(file);p!==root;p=dirname(p)){
        check(p!==dirname(p)&&validateLocalDataPath(p)===p)
        dirs.add(p)
      }
      const st=lstatSync(file,{throwIfNoEntry:false})
      if(!st)continue
      check(st.isFile()&&st.nlink===1&&st.size<=98304&&hashes.includes(digest(readFileSync(file))))
      unlinkSync(file)
    }
    for(const p of [...dirs].sort((a,b)=>b.length-a.length))rmdirSync(p)
  }
  return {root,current,remove,record:(file,raw)=>files.set(file,[digest(raw)]),
    expect:(file,values)=>files.set(file,values.map(digest))}
}
