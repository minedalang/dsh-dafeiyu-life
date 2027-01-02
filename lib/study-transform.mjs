import {currentRecord} from './skill-directory.mjs'
import {validFormula,formula,codeGuide} from './study-program.mjs'
// Private workbench adapter. A recipe contains only operations and column
// positions. There is no file, host, network or arbitrary-code interface.
import {isDeepStrictEqual} from 'node:util'
import {bindColumns,validateTable,tableFailures,tableShape,failureCodes} from './study-table.mjs'
import {randomBytes} from 'node:crypto'
import {availableSkill} from './skill-directory.mjs'

const positive=n=>Number.isSafeInteger(n)&&n>0
const fields=(x,keys)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).every(k=>keys.includes(k))
const ensure=ok=>{if(!ok)throw Error('invalid')}
const simple=new Map([
  ['trim',lines=>lines.map(line=>line.replace(/^ +| +$/g,''))],
  ['compact',lines=>lines.filter(line=>line.trim())],
  ['unique',lines=>[...new Set(lines)]],
  ['sort',lines=>lines.slice().sort()],
  ['reverse',lines=>lines.slice().reverse()],
  ['transpose',rows=>rows[0].map((_,i)=>rows.map(row=>row[i]).join('\t'))]
])
function validStep(step){
  if(typeof step==='string')return simple.has(step)
  if(!fields(step,step?.op==='compute'?['op','columns','code']:['op','columns'])||!Array.isArray(step.columns))return false
  const c=step.columns
  return c.length>0&&c.length<=8&&Array.from(c).every(positive)&&new Set(c).size===c.length&&
    (step.op==='compute'&&validFormula(step)||step.op==='select'||step.op==='count'&&c.length===1||step.op==='sum'&&c.length===2)
}
const recipe=steps=>Array.isArray(steps)&&steps.length>0&&steps.length<=8&&
  Array.from(steps).every(validStep)
function proposedRecipe(steps){
  if(recipe(steps))return true
  if(Array.isArray(steps)&&steps.length<=8&&steps.some(s=>s?.op==='compute'))throw Error('invalid-compute')
  return false
}
const outcomes=['saved','unchanged','preview','unverified','mismatch','shape','integer','capacity','empty','private']
// Optional proof belongs only to this attempt, never to the reusable recipe.
// Older writers can carry an obsolete proof through a subsequent journal row.
export function currentProof(row){
  const proof=row.processingProof
  return proof&&proof.entry===row.processingRun?.entry?proof:undefined
}
function validProof(row){
  const r=row.processingRun,p=row.processingProof
  if(p===undefined)return true
  if(!r||!fields(p,['entry','bindings','table','failed'])||!positive(p.entry)||p.entry>r.entry)return false
  if(p.entry<r.entry)return true
  if(!r.usage||(!p.bindings&&!p.table))return false
  if(Object.hasOwn(p,'bindings')&&(!r.from||!isDeepStrictEqual(bindColumns(r.steps,p.bindings),r.steps)))return false
  if(Object.hasOwn(p,'table'))validateTable(p.table)
  if(p.failed!==undefined){
    if(!p.table||r.outcome!=='unverified'||r.usage?.steps!==r.steps.length||!Array.isArray(p.failed)||
      !p.failed.length||new Set(p.failed).size!==p.failed.length||!p.failed.every(k=>failureCodes.includes(k)))return false
  }
  if(p.table){
    const body=row.processingPreview?.body??(success(r)&&row.artifact.version===r.base+Number(r.outcome==='saved')?row.artifact.body:undefined)
    if(body!==undefined&&tableFailures(body,p.table).length)return false
  }
  return true
}

export function validProcessing(row,checkText){
  const r=row.processingRun
  if(row.experiment!==undefined){
    const e=row.experiment
    if(!r||!fields(e,['outcomes','selected','steps'])||r.entry!==row.number||!Array.isArray(e.outcomes)||
      !Number.isInteger(e.steps)||e.steps<e.outcomes.length||e.steps>8||e.outcomes.length<2||e.outcomes.length>8||!Array.from(e.outcomes).every(v=>v!=='saved'&&outcomes.includes(v))||
      e.selected!==e.outcomes.indexOf('preview')+1||e.outcomes[(e.selected||1)-1]!==r.outcome)return false
  }
  try{if(!validProof(row))return false}catch{return false}
  if(row.processing!==undefined&&typeof row.processing!=='boolean')return false
  const p=row.processingPreview
  if(p!==undefined){
    if(!fields(p,['body','bytes','methodHead'])||r?.outcome!=='preview'||r.entry!==row.number||
      !r.usage||r.usage.steps!==r.steps?.length||row.event!=='research'||row.lookup?.provider!=='processWork'||
      row.artifact?.lines||row.artifact?.version!==r.base||typeof p.body!=='string'||p.body===row.artifact.body||
      Buffer.byteLength(p.body)!==p.bytes||!positive(p.bytes)||
      (r.from&&r.from.id!==row.id?typeof p.methodHead!=='string'||!/^[a-f0-9]{64}$/.test(p.methodHead):p.methodHead!==undefined)||
      (r.source&&(r.source.entry!==row.processingSource?.entry||r.source.version!==row.processingSource?.version)))return false
    try{if(!checkText(p.body,r.check).passed)return false}catch{return false}
  }
  if(r?.outcome==='preview'&&r.entry===row.number&&!p)return false
  const method=row.processingMethod
  if(method!==undefined&&!(fields(method,['entry','steps'])&&positive(method.entry)&&method.entry<=row.number&&recipe(method.steps)))return false
  if(r===undefined)return method===undefined&&row.lookup?.provider!=='processWork'
  if(!row.artifact||!r?.check)return false
  try{
    const test=checkText(row.artifact.body,r.check)
    if(success(r)&&(!method||method.entry!==r.entry||JSON.stringify(method.steps)!==JSON.stringify(r.steps)||
        row.artifact.version===r.base+(r.outcome==='saved'?1:0)&&!test.passed))return false
  }catch{return false}
  if(row.lookup?.provider==='processWork'&&row.lookup.status!==(r.outcome==='preview'?'deferred':success(r)?'received':'empty'))return false
  const u=r.usage
  if(r.source!==undefined&&!(u&&fields(r.source,['entry','version'])&&positive(r.source.entry)&&
    r.source.entry<r.entry&&positive(r.source.version)&&r.source.version<=r.base))return false
  if(u!==undefined&&!(fields(u,['steps','inputBytes','outputBytes'])&&positive(u.steps)&&u.steps<=r.steps?.length&&
    positive(u.inputBytes)&&u.inputBytes<=3600&&Number.isSafeInteger(u.outputBytes)&&u.outputBytes>=0&&u.outputBytes<=3600&&
    (r.outcome==='saved')===(u.outputBytes>0)&&(!success(r)&&r.outcome!=='mismatch'||u.steps===r.steps.length)&&
    (r.outcome!=='saved'||row.artifact.version!==r.base+1||u.outputBytes===Buffer.byteLength(row.artifact.body))))return false
  return fields(r,['steps','check','base','entry','outcome','from','missing','unexpected','over','usage','source'])&&
    positive(r.entry)&&r.entry<=row.number&&positive(r.base)&&r.base<=row.artifact?.version&&
    (r.outcome!=='saved'||r.base<row.artifact.version)&&outcomes.includes(r.outcome)&&recipe(r.steps)&&
    (r.from===undefined||fields(r.from,['id','entry'])&&positive(r.from.id)&&positive(r.from.entry))&&
    ['missing','unexpected','over'].every(k=>Number.isSafeInteger(r[k])&&r[k]>=0)&&
    (r.outcome==='mismatch')===Boolean(r.missing||r.unexpected||r.over)
}
const success=r=>r?.outcome==='saved'||r?.outcome==='unchanged'
export const processingAllowed=(row,state)=>availableSkill(row)&&(row.processing??(row.origin==='self'&&state.processSelf===true))
const ref=()=>randomBytes(12).toString('base64url')

// Cross-check each step by its invariants, before the next step can mask an
// error. Compare exact integer totals independently from the Number accumulator.
export function verifiedStep(before,step,after){
  const equal=expected=>expected.length===after.length&&expected.every((v,i)=>v===after[i])
  if(step==='trim')return equal(before.map(line=>{
    let start=0,end=line.length
    while(line[start]===' ')start++
    while(end>start&&line[end-1]===' ')end--
    return line.slice(start,end)
  }))
  if(step==='compact')return equal(before.filter(line=>/\S/u.test(line)))
  if(step==='unique')return equal(before.filter((line,i)=>before.indexOf(line)===i))
  if(step==='reverse')return before.length===after.length&&after.every((v,i)=>v===before[before.length-i-1])
  if(step==='sort'){
    const frequencies=new Map()
    for(const v of before)frequencies.set(v,(frequencies.get(v)||0)+1)
    for(const [i,v] of after.entries()){
      if(!frequencies.get(v)||i&&after[i-1]>v)return false
      frequencies.set(v,frequencies.get(v)-1)
    }
    return before.length===after.length
  }
  const matrix=before.map(v=>v.split('\t'))
  if(!matrix.length||matrix.some(row=>row.length!==matrix[0].length))return false
  if(step==='transpose')return after.length===matrix[0].length&&after.every((line,i)=>{
    const cells=line.split('\t')
    return cells.length===matrix.length&&cells.every((v,j)=>v===matrix[j][i])
  })
  if(step.columns.some(c=>c>matrix[0].length))return false
  if(step.op==='compute')return validStep(step)&&matrix.length===after.length&&matrix.every((row,i)=>{
    const n=formula(row,step,true)
    return n!==null&&after[i]===before[i]+'\t'+n
  })
  if(step.op==='select')return after.length===matrix.length&&after.every((line,i)=>{
    const cells=line.split('\t')
    return cells.length===step.columns.length&&cells.every((v,j)=>v===matrix[i][step.columns[j]-1])
  })
  if(!['sum','count'].includes(step.op))return false
  const [key,value]=step.columns
  const totals=new Map()
  for(const cells of matrix){
    const group=cells[key-1]
    if(!group.trim()||step.op==='sum'&&!/^-?\d+$/.test(cells[value-1]))return false
    const total=(totals.get(group)??0n)+(step.op==='sum'?BigInt(cells[value-1]):1n)
    if(total>BigInt(Number.MAX_SAFE_INTEGER)||total<BigInt(Number.MIN_SAFE_INTEGER))return false
    totals.set(group,total)
  }
  return equal(Array.from(totals,([k,n])=>k+'\t'+n))
}

function operate(lines,step){
  if(typeof step==='string'&&step!=='transpose')return simple.get(step)(lines)
  const rows=lines.map(line=>line.split('\t'))
  const width=rows[0].length
  if(rows.some(row=>row.length!==width))return 'shape'
  if(step==='transpose')return simple.get(step)(rows)
  if(step.columns.some(c=>c>width))return 'shape'
  const columns=step.columns.map(c=>c-1)
  if(step.op==='compute'){
    const output=[]
    for(const [i,row] of rows.entries()){
      const n=formula(row,step)
      if(n===null)return 'integer'
      output.push(lines[i]+'\t'+n)
    }
    return output
  }
  if(step.op==='select')return rows.map(row=>columns.map(i=>row[i]).join('\t'))
  const totals=new Map()
  for(const row of rows){
    const key=row[columns[0]],value=row[columns[1]]
    if(!key.trim())return 'shape'
    if(step.op==='sum'&&!/^-?\d+$/.test(value))return 'integer'
    const add=step.op==='count'?1:Number(value)
    const sum=(totals.get(key)??0)+add
    if(!Number.isSafeInteger(add)||!Number.isSafeInteger(sum))return 'integer'
    totals.set(key,sum)
  }
  return [...totals].map(([key,n])=>key+'\t'+n)
}

// The same bounded computation runs again on fresh ledger objects at acceptance.
// No proposed text, path, host callback or transient reference is an input here.
function calculate(row,material,steps,criteria,from,now,safe,checkText,preview,methodHead,{bindings,table}={}){
  const work=row.artifact
  const processingRun={steps,check:criteria,base:work.version,entry:row.number+1,from,missing:0,unexpected:0,over:0}
  const processingProof=bindings||table?{entry:processingRun.entry,...(bindings?{bindings}:{}),...(table?{table}:{})}:undefined
  const usage={inputBytes:Buffer.byteLength(material.body),steps:0,outputBytes:0}
  processingRun.usage=usage
  if(material!==work)processingRun.source={entry:material.entry,version:material.version}
  function finish(outcome,artifact){
    if(artifact)usage.outputBytes=Buffer.byteLength(artifact.body)
    processingRun.outcome=outcome
    return {event:'research',processingRun,processingProof,...(artifact?{artifact}:{}),
      ...(success(processingRun)?{processingMethod:{entry:processingRun.entry,steps}}:{}),
      lookup:{provider:'processWork',status:outcome==='preview'?'deferred':success(processingRun)?'received':'empty',at:now()}}
  }
  let body=material.body
  for(const step of steps){
    usage.steps++
    const before=body.split(/\r\n?|\n/)
    const lines=operate(before,step)
    if(typeof lines==='string')return finish(lines)
    body=lines.join('\n')
    if(body.length>1200)return finish('capacity')
    if(!body.trim())return finish('empty')
    if(!safe(body,1200))return finish('private')
    if(!verifiedStep(before,step,lines))return finish('unverified')
  }
  if(table){
    const failed=tableFailures(body,table)
    if(failed.length){
      processingProof.failed=failed
      return finish('unverified')
    }
  }
  const test=checkText(body,criteria)
  if(!test.passed){
    Object.assign(processingRun,{missing:test.missing.length,unexpected:test.unexpected.length,over:test.over})
    return finish('mismatch')
  }
  if(body===work.body)return finish('unchanged')
  if(preview){
    const update=finish('preview')
    update.processingPreview={body,bytes:Buffer.byteLength(body),...(methodHead?{methodHead}:{})}
    return update
  }
  return finish('saved',{name:work.name,body,version:work.version+1,entry:row.number+1,parent:work.entry})
}

export function verifyPreview(row,material,now,safe,checkText){
  const r=row.processingRun,p=row.processingPreview
  ensure(p&&r.outcome==='preview'&&r.entry===row.number&&material)
  const output=calculate(row,material,r.steps,r.check,r.from,now,safe,checkText,false,undefined,currentProof(row))
  ensure(output.artifact?.body===p.body&&output.processingRun.usage.outputBytes===p.bytes&&
    output.processingRun.usage.inputBytes===r.usage.inputBytes&&output.processingRun.usage.steps===r.usage.steps)
  return output
}

export function processingOffer(visible,state,safe,checkText,readSource,previewReady){
  const inputs=new Map()
  // Bind the immutable input separately from the writable current head.
  // Only shape and version are offered. The source body stays local.
  const works=new Map(),methods=new Map(),previews=new Map()
  const current=(read,ready)=>[...inputs.values()].every(({row,work})=>read(row)?.body===work.body)&&
    [...previews].every(([id,pending])=>ready(id)===pending.ready)
  for(const row of visible.slice(0,2)){
    if(!processingAllowed(row,state))continue
    if(row.processingSource){
      const work=readSource(row)
      if(work)inputs.set(row.id,{row,work,sourceRef:ref()})
    }
    if(row.artifact&&!row.artifact.lines)works.set(row.id,ref())
    if(row.processingPreview)previews.set(row.id,{previewRef:ref(),ready:previewReady(row.id)})
    if(currentRecord(row,row.processingMethod))methods.set(row.id,ref())
  }
  function describe(row){
    const workRef=works.get(row.id),recipeRef=methods.get(row.id)
    if(!processingAllowed(row,state))return {}
    const source=inputs.get(row.id)
    const readOnly=source?{sourceRef:source.sourceRef,version:source.work.version,
      ...tableShape(source.work.body)}:undefined
    const run=row.processingRun
    const pending=previews.get(row.id)
    const preview=previews.has(row.id)?{previewRef:pending.previewRef,...(pending.ready?{body:row.processingPreview.body}:{blocked:true})}:undefined
    return {workRef,workShape:workRef?tableShape(row.artifact.body):undefined,readOnly,preview,processingProof:currentProof(row),recipeRef,recipeSteps:recipeRef&&run?.entry!==row.processingMethod.entry?row.processingMethod.steps:undefined,
      processingRun:run&&{...run,from:undefined,...(!currentRecord(row,run)?{beforeReframe:true}:{})}}
  }
  function run(row,input,now){
    ensure(works.has(row.id)&&input?.workRef===works.get(row.id))
    if(previews.has(row.id)){
      ensure(fields(input,['workRef','previewRef','action'])&&input.previewRef===previews.get(row.id).previewRef)
      ensure(input.action==='cancel'||input.action==='save'&&previews.get(row.id).ready)
      return {resolveProcessing:input.action}
    }
    // Evaluate ranked alternatives from the same immutable input. Total
    // operations share the existing eight-step limit. Only the first verified
    // changed result may become a preview. No candidate calls an adapter.
    if(Object.hasOwn(input,'alternatives')){
      ensure(fields(input,['workRef','sourceRef','alternatives','check','table'])&&Array.isArray(input.alternatives)&&
        input.alternatives.length>=2&&input.alternatives.length<=8&&Array.from(input.alternatives).every(proposedRecipe)&&
        input.alternatives.reduce((n,a)=>n+a.length,0)<=8)
      const {alternatives,...common}=input
      const results=alternatives.map(steps=>run(row,{...common,steps,preview:true},now))
      const outcomes=results.map(v=>v.processingRun.outcome)
      const selected=outcomes.indexOf('preview')+1
      const result=results[(selected||1)-1]
      const steps=results.reduce((n,x)=>n+x.processingRun.usage.steps,0)
      return {...result,experiment:{outcomes,selected,steps}}
    }
    ensure(fields(input,['workRef','sourceRef','steps','recipeRef','check','preview','bindings','table'])&&
      (!Object.hasOwn(input,'preview')||typeof input.preview==='boolean')&&
      (Object.hasOwn(input,'steps')!==Object.hasOwn(input,'recipeRef')))
    if(Object.hasOwn(input,'table'))validateTable(input.table)
    if(Object.hasOwn(input,'bindings'))ensure(Object.hasOwn(input,'recipeRef')&&input.bindings!==undefined)
    const work=row.artifact
    let material=work
    if(Object.hasOwn(input,'sourceRef')){
      const source=inputs.get(row.id)
      ensure(source&&source.sourceRef===input.sourceRef)
      material=source.work
    }
    let steps=input.steps,from
    if(Object.hasOwn(input,'recipeRef')){
      const source=visible.slice(0,2).find(r=>methods.has(r.id)&&methods.get(r.id)===input.recipeRef)
      ensure(source)
      steps=bindColumns(source.processingMethod.steps,input.bindings)
      from={id:source.id,entry:source.processingMethod.entry}
    }
    ensure(proposedRecipe(steps)&&input.check)
    // Validate the new target's own criteria before processing, even when
    // the source turns out to have the wrong number of columns.
    checkText(work.body,input.check)
    const methodHead=from&&from.id!==row.id?state.projects.find(p=>p.id===from.id).head:undefined
    return calculate(row,material,steps,input.check,from,now,safe,checkText,input.preview,methodHead,input)
  }
  return {describe,run,current,available:works.size>0,canUse:id=>works.has(id)}
}

export const processingGuide='workbench.process 也可用 alternatives:[步骤数组,步骤数组,…] 代替 steps，按偏好在同一输入上分别试算，共用 check 和可选 table、sourceRef，总计不超过8步，不填 preview。experiment.outcomes 按顺序给结果，selected 为首个通过且有变化的序号，0 表示没有。仅出预览，确认前不改稿。目标必须是本轮本题 workRef 指向的文字作品。默认用现稿；仅在有 readOnly 时可另填 sourceRef 为它的原值，改用主人指定的同题只读版本做输入，仍向现稿追加新版。input 填 workRef、check（同文字自检）和 steps，或以已展开的 recipeRef 代替 steps 复试，只借最后通过的步骤（recipeSteps 或成功的 processingRun.steps），重新填本题条件。仅复用时可给 bindings:[{step,columns}]，按从1开始的步骤号换列，列数不变，列号以该步输入为准。workShape 和 readOnly 给行列数，columns 为 null 表示不齐。steps 为1至8项，按序选 "trim"（去行首尾空格）、"compact"（去空行）、"unique"（行去重）、"sort"（按字符排序）、"reverse"（行倒序）、"transpose"（行列转置）或 {op,columns}。表格用制表符分列、每行等宽、无表头，列号从1开始。select 选列重排（至多8列），count 按一列计数，sum 按第一选列分组累加第二选列整数。也可自编 {op:"compute",columns,code}，每行追加最后指令算出的整数，c1、c2 等按所选列顺序取值，至多8列，gt 返回1或0，各步都须为安全整数。例如 code:[["mul","c1","c2"],["max","v1",0]]。'+codeGuide+'逐步限1200字。可另填 table 核验最终等宽表格，按需给行数 rows、列数 columns、非空联合唯一键列号数组 uniqueBy、安全整数列号数组 integers、整列求和期望 totals:[{column,value}]，各数组至多8项。分组结果可附 groups:{by,column,values:[{key,value}]}，by 为组名列号，column 为数值列号。按任务独立列出全部预期组名（逐字匹配，单行64字内）和对应安全整数，每组恰好一行，顺序不限。processingProof.failed 给出失败项。通过且变化才追加新版。可填 preview:true 先单独预览，未改稿也未保留新方法。已有 preview 时本工具只能填本轮 {workRef,previewRef,action}，核对正文后用 save 重算并保存，或 cancel 取消。preview.blocked 时仅能取消。其他本题记录更新会使预览失效。processingRun.outcome 中 preview 曾生成预览（仅当前 preview 可操作），saved 已保存，unchanged 无变化，mismatch 未满足自定条件，shape 表格或分组键不合适，integer 非安全整数，capacity 太长，empty 空结果，private 不适合留存，unverified 逐步或表格核验失败。失败保留原稿。通过自检也需要核对含义。'
