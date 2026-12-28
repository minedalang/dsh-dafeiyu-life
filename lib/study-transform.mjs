// Private workbench adapter. A recipe contains only operations and column
// positions. There is no file, host, network or arbitrary-code interface.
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
  if(!fields(step,['op','columns'])||!Array.isArray(step.columns))return false
  const c=step.columns
  return c.length>0&&c.length<=8&&Array.from(c).every(positive)&&new Set(c).size===c.length&&
    (step.op==='select'||step.op==='count'&&c.length===1||step.op==='sum'&&c.length===2)
}
const recipe=steps=>Array.isArray(steps)&&steps.length>0&&steps.length<=8&&
  Array.from(steps).every(validStep)
const outcomes=['saved','unchanged','mismatch','shape','integer','capacity','empty','private']
export function validProcessing(row,checkText){
  const r=row.processingRun
  if(row.processing!==undefined&&typeof row.processing!=='boolean')return false
  const method=row.processingMethod
  if(method!==undefined&&!(fields(method,['entry','steps'])&&positive(method.entry)&&method.entry<=row.number&&recipe(method.steps)))return false
  if(r===undefined)return method===undefined&&row.lookup?.provider!=='processWork'
  if(!row.artifact||!r?.check)return false
  try{
    const test=checkText(row.artifact.body,r.check)
    if(success(r)&&(!method||method.entry!==r.entry||JSON.stringify(method.steps)!==JSON.stringify(r.steps)||
        row.artifact.version===r.base+(r.outcome==='saved'?1:0)&&!test.passed))return false
  }catch{return false}
  if(row.lookup?.provider==='processWork'&&row.lookup.status!==(success(r)?'received':'empty'))return false
  return fields(r,['steps','check','base','entry','outcome','from','missing','unexpected','over'])&&
    positive(r.entry)&&r.entry<=row.number&&positive(r.base)&&r.base<=row.artifact?.version&&
    (r.outcome!=='saved'||r.base<row.artifact.version)&&outcomes.includes(r.outcome)&&recipe(r.steps)&&
    (r.from===undefined||fields(r.from,['id','entry'])&&positive(r.from.id)&&positive(r.from.entry))&&
    ['missing','unexpected','over'].every(k=>Number.isSafeInteger(r[k])&&r[k]>=0)&&
    (r.outcome==='mismatch')===Boolean(r.missing||r.unexpected||r.over)
}
const success=r=>r?.outcome==='saved'||r?.outcome==='unchanged'
const allowed=(row,state)=>availableSkill(row)&&(row.processing??(row.origin==='self'&&state.processSelf===true))
const ref=()=>randomBytes(12).toString('base64url')

function operate(lines,step){
  if(typeof step==='string'&&step!=='transpose')return simple.get(step)(lines)
  const rows=lines.map(line=>line.split('\t'))
  const width=rows[0].length
  if(rows.some(row=>row.length!==width))return 'shape'
  if(step==='transpose')return simple.get(step)(rows)
  if(step.columns.some(c=>c>width))return 'shape'
  const columns=step.columns.map(c=>c-1)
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

export function processingOffer(visible,state,safe,checkText){
  const works=new Map(),methods=new Map()
  for(const row of visible.slice(0,2)){
    if(!allowed(row,state))continue
    if(row.artifact&&!row.artifact.lines)works.set(row.id,ref())
    if(row.processingMethod)methods.set(row.id,ref())
  }
  function describe(row){
    const workRef=works.get(row.id),recipeRef=methods.get(row.id)
    if(!allowed(row,state))return {}
    const run=row.processingRun
    return {workRef,recipeRef,recipeSteps:recipeRef&&run?.entry!==row.processingMethod.entry?row.processingMethod.steps:undefined,
      processingRun:run&&{...run,from:undefined}}
  }
  function run(row,input,now){
    ensure(works.has(row.id)&&input?.workRef===works.get(row.id)&&
      fields(input,['workRef','steps','recipeRef','check'])&&
      (Object.hasOwn(input,'steps')!==Object.hasOwn(input,'recipeRef')))
    const work=row.artifact
    let steps=input.steps,from
    if(Object.hasOwn(input,'recipeRef')){
      const source=visible.slice(0,2).find(r=>methods.has(r.id)&&methods.get(r.id)===input.recipeRef)
      ensure(source)
      steps=source.processingMethod.steps
      from={id:source.id,entry:source.processingMethod.entry}
    }
    ensure(recipe(steps)&&input.check)
    // Validate the new target's own criteria before processing, even when
    // the source turns out to have the wrong number of columns.
    checkText(work.body,input.check)
    const processingRun={steps,check:input.check,base:work.version,entry:row.number+1,from,missing:0,unexpected:0,over:0}
    function finish(outcome,artifact){
      processingRun.outcome=outcome
      return {event:'research',processingRun,...(artifact?{artifact}:{}),
        ...(success(processingRun)?{processingMethod:{entry:processingRun.entry,steps}}:{}),
        lookup:{provider:'processWork',status:success(processingRun)?'received':'empty',at:now()}}
    }
    let body=work.body
    for(const step of steps){
      const lines=operate(body.split(/\r\n?|\n/),step)
      if(typeof lines==='string')return finish(lines)
      body=lines.join('\n')
      if(body.length>1200)return finish('capacity')
      if(!body.trim())return finish('empty')
      if(!safe(body,1200))return finish('private')
    }
    const test=checkText(body,input.check)
    if(!test.passed){
      Object.assign(processingRun,{missing:test.missing.length,unexpected:test.unexpected.length,over:test.over})
      return finish('mismatch')
    }
    if(body===work.body)return finish('unchanged')
    return finish('saved',{name:work.name,body,version:work.version+1,entry:row.number+1,parent:work.entry})
  }
  return {describe,run,available:works.size>0,canUse:id=>works.has(id)}
}

export const processingGuide='workbench.process 只处理本轮本题 workRef 指向的文字作品。input 填 workRef、check（同文字自检）和 steps，或以已展开的 recipeRef 代替 steps 复试，只借最后通过的步骤（recipeSteps 或成功的 processingRun.steps），重新填本题条件。steps 为1至8项，按序选 "trim"（去行首尾空格）、"compact"（去空行）、"unique"（行去重）、"sort"（按字符排序）、"reverse"（行倒序）、"transpose"（行列转置）或 {op,columns}。表格用制表符分列、每行等宽、无表头，列号从1开始。select 选列重排（至多8列），count 按一列计数，sum 按第一选列分组累加第二选列整数。逐步限1200字。通过且变化才追加新版。processingRun.outcome 中 saved 已保存，unchanged 无变化，mismatch 未满足自定条件，shape 表格或分组键不合适，integer 非安全整数，capacity 太长，empty 空结果，private 不适合留存。失败保留原稿。通过自检也需要核对含义。'
