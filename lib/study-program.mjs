import {generalExperienceSourceSafe} from './life-private-policy.mjs'
// Straight-line programs over numbers only. No strings except fixed register
// names and opcodes. A reference can never address another row or project.
const arity=new Map(['add','sub','mul','min','max','gt','diff'].map(op=>[op,2]))
arity.set('if',3)
export function validCode(code,inputs,byte=false){
  if(!Array.isArray(code)||!code.length||code.length>16)return false
  const names=new Set(inputs)
  const valid=x=>names.has(x)||Number.isSafeInteger(x)&&(byte?x>=0&&x<=255:generalExperienceSourceSafe(String(x)))
  for(const [index,line] of code.entries()){
    if(!Array.isArray(line)||!arity.has(line[0])||line.length!==arity.get(line[0])+1||
      !Array.from(line).slice(1).every(valid))return false
    names.add('v'+(index+1))
  }
  return true
}

export function validPixels(step){
  const inputs=['r','g','b','x','y']
  if(!validCode(step.code,inputs,true)||!Array.isArray(step.rgb)||step.rgb.length!==3)return false
  const names=new Set([...inputs,...step.code.map((_,i)=>'v'+(i+1))])
  return Array.from(step.rgb).every(x=>names.has(x)||Number.isInteger(x)&&x>=0&&x<=255)
}

export const validFormula=step=>validCode(step.code,step.columns.map((_,i)=>'c'+(i+1)))

// The second pass uses exact integers, checking each intermediate as well
// as the appended result. Neither pass converts arbitrary text into code.
export function formula(row,step,exact=false){
  const convert=exact?BigInt:Number
  const limit=Number.MAX_SAFE_INTEGER
  const inRange=x=>exact?x>=-limit&&x<=limit:Number.isSafeInteger(x)
  const values=new Map()
  for(const [i,column] of step.columns.entries()){
    const cell=row[column-1]
    if(!/^-?\d+$/.test(cell)||!inRange(convert(cell)))return null
    values.set('c'+(i+1),convert(cell))
  }
  for(const [i,[op,...args]] of step.code.entries()){
    const [a,b,c]=args.map(x=>typeof x==='number'?convert(x):values.get(x))
    let value
    switch(op){
      case 'add':value=a+b;break
      case 'sub':value=a-b;break
      case 'mul':value=a*b;break
      case 'diff':value=a>b?a-b:b-a;break
      case 'min':value=a<b?a:b;break
      case 'max':value=a>b?a:b;break
      case 'gt':value=convert(a>b?1:0);break
      case 'if':value=a?b:c;break
      default:return null
    }
    if(!inRange(value))return null
    values.set('v'+(i+1),value)
  }
  return String(values.get('v'+step.code.length))
}

export const codeGuide='code 是1至16行指令数组，第1行结果叫 v1，依次类推，只读输入、整数或前面行的结果。每行为 [操作,甲,乙]，可用 add、sub、mul、min、max、diff（绝对差）、gt（甲大于乙），或 ["if",条件,非零时取值,否则取值]。'
