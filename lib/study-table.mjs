// Pure TSV checks on the finished candidate. No tool calls, access to the
// project directory or inference from names, units or example values.
import {generalExperienceSourceSafe,privateLabelSafe} from './life-private-policy.mjs'
const positive=n=>Number.isSafeInteger(n)&&n>0
const list=items=>Array.isArray(items)&&items.length>0&&items.length<=8
const record=(obj,keys)=>obj&&typeof obj==='object'&&!Array.isArray(obj)&&
  Object.keys(obj).length>0&&Object.keys(obj).every(k=>keys.includes(k))
const ensure=ok=>{if(!ok)throw Error('invalid')}
const columns=items=>list(items)&&Array.from(items).every(positive)&&new Set(items).size===items.length

// Bind against the input of each named step, not the initial file. A select
// or transpose can change the meaning of every column downstream.
export function bindColumns(steps,bindings){
  if(bindings===undefined)return steps
  ensure(list(bindings))
  const result=steps.slice(),seen=new Set()
  for(const item of bindings){
    ensure(record(item,['step','columns'])&&positive(item.step)&&!seen.has(item.step)&&columns(item.columns))
    const previous=steps[item.step-1]
    ensure(previous?.columns?.length===item.columns.length)
    seen.add(item.step)
    result[item.step-1]={op:previous.op,columns:item.columns.slice()}
  }
  return result
}

const rules=['rows','columns','uniqueBy','integers','totals','groups']
export function validateTable(table){
  ensure(record(table,rules))
  for(const key of Object.keys(table)){
    const value=table[key]
    if(key==='rows'||key==='columns')ensure(positive(value))
    else if(key==='groups'){
      ensure(record(value,['by','column','values'])&&columns([value.by,value.column])&&list(value.values))
      const keys=new Set()
      for(const pair of value.values){
        ensure(record(pair,['key','value'])&&Number.isSafeInteger(pair.value))
        const name=pair.key
        ensure(typeof name==='string'&&name.trim()&&name.length<=64&&!/[\t\r\n]/.test(name)&&
          generalExperienceSourceSafe(name)&&privateLabelSafe(name)&&!keys.has(name))
        keys.add(name)
      }
      if(table.rows)ensure(table.rows===keys.size)
    }else if(key==='totals'){
      ensure(list(value))
      for(const item of value)ensure(record(item,['column','value'])&&positive(item.column)&&Number.isSafeInteger(item.value))
      ensure(columns(value.map(item=>item.column)))
    }else ensure(columns(value))
  }
  const indices=[...(table.uniqueBy||[]),...(table.integers||[]),...(table.totals||[]).map(t=>t.column)]
  if(table.groups)indices.push(table.groups.by,table.groups.column)
  if(table.columns)ensure(indices.every(n=>n<=table.columns))
}

const integer=v=>/^-?\d+$/.test(v)&&Number.isSafeInteger(Number(v))
export const failureCodes=['shape',...rules]
export function tableFailures(body,table){
  validateTable(table)
  const rows=body.split(/\r\n?|\n/).map(line=>line.split('\t'))
  const width=rows[0].length
  if(rows.some(row=>row.length!==width))return ['shape']
  const failed=[]
  if(table.rows&&rows.length!==table.rows)failed.push('rows')
  if(table.columns&&width!==table.columns)failed.push('columns')
  if(table.uniqueBy){
    const seen=new Set()
    for(const row of rows){
      const parts=table.uniqueBy.map(c=>row[c-1])
      const key=JSON.stringify(parts)
      if(parts.some(v=>!v?.trim())||seen.has(key)){
        failed.push('uniqueBy')
        break
      }
      seen.add(key)
    }
  }
  if(table.integers?.some(c=>rows.some(row=>!integer(row[c-1]))))failed.push('integers')
  if(table.totals?.some(({column,value})=>{
    let sum=0n
    for(const row of rows){
      const cell=row[column-1]
      if(!integer(cell))return true
      sum+=BigInt(cell)
    }
    return sum!==BigInt(value)
  }))failed.push('totals')
  if(table.groups){
    // A total alone cannot detect two groups exchanging quantities.
    // Consume each expected key once. Output order is immaterial.
    const {by,column,values}=table.groups
    const remaining=new Map(values.map(pair=>[pair.key,pair.value]))
    if(rows.length!==remaining.size||rows.some(row=>{
      const key=row[by-1],cell=row[column-1]
      if(!integer(cell)||remaining.get(key)!==Number(cell))return true
      remaining.delete(key)
      return false
    }))failed.push('groups')
  }
  return failed
}

// Aggregate shape only. Do not expose headings, samples or column values.
export function tableShape(body){
  const lines=body.split(/\r\n?|\n/)
  const width=lines[0].split('\t').length
  return {rows:lines.length,columns:lines.every(line=>line.split('\t').length===width)?width:null}
}
