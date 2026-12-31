import {validPixels,codeGuide} from './study-program.mjs'
// A private recipe is data, never a path, callback, caption or a source image.
// Only the fixed renderer accepts the expanded operation list.
const range=(n,low,high)=>Number.isSafeInteger(n)&&n>=low&&n<=high
const keys=(o,...names)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===names.length&&
  names.every(k=>Object.hasOwn(o,k))
function operation(s){
  if(typeof s==='string')return ['mirror','flip','left','right','gray','invert'].includes(s)
  if(keys(s,'op','percent'))return ['brightness','contrast','color'].includes(s.op)&&range(s.percent,0,200)
  if(keys(s,'op','code','rgb')&&s.op==='pixels')return validPixels(s)
  return keys(s,'op','width','rgb')&&s.op==='border'&&range(s.width,1,64)&&
    Array.isArray(s.rgb)&&s.rgb.length===3&&Array.from(s.rgb).every(n=>range(n,0,255))
}
export const validEffects=steps=>Array.isArray(steps)&&range(steps.length,1,8)&&Array.from(steps).every(operation)&&
  steps.reduce((n,s)=>n+(s.op==='pixels'?s.code.length:0),0)<=16
export const validImageMethod=(m,number)=>keys(m,'entry','effects')&&range(m.entry,1,number)&&validEffects(m.effects)

export function expandEffects(steps,projects){
  if(!Array.isArray(steps)||!range(steps.length,1,8))throw Error('invalid')
  const expanded=Array.from(steps,s=>{
    if(!keys(s,'from','number','step'))return s
    const method=projects.find(p=>p.id===s.from)?.imageMethod
    if(!method||method.entry!==s.number||!range(s.step,1,method.effects.length))throw Error('invalid')
    return method.effects[s.step-1]
  })
  if(!validEffects(expanded))throw Error(expanded.some(s=>s?.op==='pixels')?'invalid-pixels':'invalid')
  return structuredClone(expanded)
}

export const imageGuide='草稿可自编 effects 数组，按顺序处理选区后再配字。1至8步，可混合 mirror 左右翻、flip 上下翻、left 或 right 转90度、gray、invert、{op:"brightness"或"contrast"或"color",percent:0至200整数}、{op:"border",width:1至64整数像素,rgb:[红,绿,蓝]}（各0至255整数）。可自编 {op:"pixels",code,rgb} 逐像素计算，全部步骤共16行。'+codeGuide+'输入 r、g、b 和从左到右、从上到下的 x、y 均为0至255，常量同范围。结果逐行截到此范围，mul 向下取整甲×乙/255，gt 返回255或0。rgb 指定输出三通道，例如 {op:"pixels",code:[["gt","x",127],["if","v1","b","r"]],rgb:["v2","g","b"]}。可插入 {from:展开题id,number:imageMethod.entry,step:从1开始的序号} 重组旧步骤。只借处理步骤，重选本题材料。成图实际入库后，写笔记时可附 keepImage:true、method、review 留下这套处理供以后改编。'
