// A file trial lives in the existing journal. Only host-measured finite
// differences are retained. Never persist the full file or parse tool prose.
import {nativeRelativePath} from './study-native-workspace.mjs'

const only=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).every(k=>keys.includes(k))
const pos=n=>Number.isSafeInteger(n)&&n>0
const count=n=>Number.isSafeInteger(n)&&n>=0
const digest=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v)
const check=x=>{if(!x)throw Error('invalid')}
const reference=v=>only(v,['id','number','entry'])&&pos(v.id)&&pos(v.number)&&pos(v.entry)&&v.entry<=v.number
const validReview=(v,safe)=>only(v,['method','next'])&&safe(v.method,240)&&safe(v.next,240)
const metrics=['passed','chars','missing','unexpected','over','outOfOrder','lineMismatch']

function measure(text,rules,checkText){
  const result=checkText(text,rules)
  const {chars,over,passed,missing,unexpected,matchedParts,actualLengths,lineCount}=result
  return {passed,chars,over,missing:missing.length,unexpected:unexpected.length,
    outOfOrder:rules.sequence?rules.sequence.length-matchedParts:0,
    lineMismatch:rules.lineLengths?lineCount!==rules.lineLengths.length||
      actualLengths.some((n,i)=>n!==rules.lineLengths[i]):false}
}
function validResult(v,rules){
  return only(v,metrics)&&pos(v.chars)&&v.chars<=1200&&count(v.over)&&v.over===Math.max(0,v.chars-(rules.maxChars??1200))&&
    count(v.missing)&&v.missing<=(rules.required?.length??0)&&count(v.unexpected)&&v.unexpected<=(rules.avoid?.length??0)&&
    count(v.outOfOrder)&&v.outOfOrder<=(rules.sequence?.length??0)&&typeof v.lineMismatch==='boolean'&&
    (!v.lineMismatch||!!rules.lineLengths)&&v.passed===!(v.over||v.missing||v.unexpected||v.outOfOrder||v.lineMismatch)
}
export function validPractice(row,safe,checkText){
  const p=row.nativePractice
  if(p===undefined)return true
  try{
    if(!only(p,['entry','written','path','digest','generation','grant','rules','result','previous','from','review'])||
      !pos(p.entry)||p.entry>row.number||!pos(p.written)||p.written>=p.entry||!digest(p.digest)||!digest(p.generation)||
      !nativeRelativePath(p.path)||!safe(p.path,240)||!count(p.grant))return false
    const m=[row.nativeMaterial,...(row.nativeMaterials??[])].find(item=>item?.path===p.path)
    if(!m||m.generation!==p.generation||m.entry<p.written||m.entry===p.written&&m.digest!==p.digest)return false
    if(p.entry===row.number){
      const r=row.nativeWork
      if(r?.entry!==p.entry||r.tool!=='read'||r.status!=='received'||r.source||r.unchecked||
        r.generation!==p.generation||r.grant!==p.grant||m.checked!==p.entry||!m.match)return false
    }
    checkText('验',p.rules) // use the same rule validator as ordinary practice
    return validResult(p.result,p.rules)&&(p.review===undefined||validReview(p.review,safe))&&
      (p.from===undefined||reference(p.from)&&p.from.id!==row.id)&&
      (p.previous===undefined||only(p.previous,['entry','result'])&&pos(p.previous.entry)&&
        p.previous.entry<p.written&&validResult(p.previous.result,p.rules))
  }catch{return false}
}

// A transfer is one hop. A target can repeat it only while the same source
// edition remains authorized. An edit keeps the old test as a comparison,
// never as a pass on the new bytes.
export function practiceWindow({rows,allRows,current,resolve,generation,grant,checkText}){
  function own(row){
    const p=row?.nativePractice
    if(p&&p.generation===generation&&p.grant===grant&&current(row).some(m=>m.path===p.path))return p
  }
  const written=(row,p)=>resolve({id:row.id,number:row.number,entry:p.written},p.path,allRows)
  function source(ref,candidates){
    const row=candidates.find(r=>r.id===ref.id&&r.number===ref.number)
    const p=own(row)
    if(!p||p.entry!==ref.entry||p.from||!p.review)return
    const material=written(row,p)
    if(material?.digest===p.digest&&material.match!==false&&(!material.observedDigest||material.observedDigest===p.digest))return p
  }
  function active(row){
    const p=own(row)
    if(p&&(!p.from||source(p.from,allRows)))return p
  }
  function describe(row){
    const p=active(row)
    if(!p)return
    const {digest,generation,grant,...shown}=p
    const material=written(row,p)
    return {...shown,sameVersion:material?.digest===digest&&material.match!==false&&
      (!material.observedDigest||material.observedDigest===digest)}
  }
  function prepare(row,input,m){
    const keys=['check','retry','reuse'].filter(k=>Object.hasOwn(input,k))
    if(!keys.length)return
    check(keys.length===1&&m&&generation&&!input.from)
    const previous=active(row)
    let rules,prior,from
    if(keys[0]==='retry'){
      check(previous&&input.retry===previous.entry&&m.path===previous.path&&m.entry>previous.entry&&m.digest!==previous.digest)
      rules=previous.rules
      prior={entry:previous.entry,result:previous.result}
      from=previous.from
    }else if(keys[0]==='reuse'){
      from=input.reuse
      check(reference(from)&&from.id!==row.id)
      const other=source(from,rows)
      check(other&&other.digest!==m.digest)
      rules=other.rules
    }else rules=input.check
    checkText('验',rules)
    return text=>({entry:row.number+1,written:m.entry,path:m.path,digest:m.digest,generation,grant,
      rules,result:measure(text,rules,checkText),...(prior?{previous:prior}:{}),...(from?{from}:{})})
  }
  return {describe,prepare}
}
