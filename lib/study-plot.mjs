// Byte registers use the pixel language. No eval, file handles, nested
// instructions or caller-defined loop bounds outside the sketch limits.
import {validCode,codeGuide} from './study-program.mjs'
import {sketchPng} from './study-sketch.mjs'
const exact=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k))
const range=(n,l,h)=>Number.isInteger(n)&&n>=l&&n<=h
const inputs=['t','i','a','b']
const byte=n=>range(n,0,255)
function valid(p){
  if(!exact(p,['lines','points','a','b','code','xy'])||!range(p.lines,1,24)||!range(p.points,2,128)||
     p.lines*p.points>128||!byte(p.a)||!byte(p.b)||!validCode(p.code,inputs,true))return false
  const regs=new Set([...inputs,...p.code.map((_,j)=>'v'+(j+1))])
  return Array.isArray(p.xy)&&p.xy.length===2&&Array.from(p.xy).every(v=>byte(v)||regs.has(v))
}
export const validPlotMethod=(m,n)=>exact(m,['entry','program'])&&range(m.entry,1,n)&&valid(m.program)
function sample(p,t,i){
  const reg=new Map([['t',t],['i',i],['a',p.a],['b',p.b]])
  const read=v=>typeof v==='number'?v:reg.get(v)
  for(const [j,[op,...args]] of p.code.entries()){
    const [a,b,c]=args.map(read)
    let v
    switch(op){
      case 'add':v=Math.min(255,a+b);break
      case 'sub':v=Math.max(0,a-b);break
      case 'mul':v=Math.floor(a*b/255);break
      case 'min':v=Math.min(a,b);break
      case 'max':v=Math.max(a,b);break
      case 'diff':v=Math.abs(a-b);break
      case 'gt':v=a>b?255:0;break
      case 'if':v=a?b:c;break
      default:throw Error('invalid')
    }
    reg.set('v'+(j+1),v)
  }
  return p.xy.map(read)
}
export function renderPlot(input,projects,strokes){
  let program=input
  if(exact(input,['from','entry','a','b'])){
    const m=projects.find(p=>p.id===input.from)?.plotMethod
    if(!m||m.entry!==input.entry)throw Error('invalid')
    program={...m.program,a:input.a,b:input.b}
  }
  if(!valid(program))throw Error('invalid')
  const axis=(j,n)=>Math.floor(255*j/Math.max(n-1,1))
  const lines=Array.from({length:program.lines},(_,i)=>Array.from({length:program.points},(_,t)=>
    sample(program,axis(t,program.points),axis(i,program.lines))))
  if(!strokes(lines))throw Error('invalid')
  sketchPng(lines)
  return {program,lines}
}
export const plotGuide='已展开且可修订理解的题，可在 note、next、method 旁附 plot:{lines,points,a,b,code,xy} 从空白画线，不另附 sketch。1至24条线，每线至少2点，合计至多128点。'+codeGuide+'t 是点进度，i 是线进度（单线为0），均从0到255。参数 a、b 与常量均为0到255整数，每步限在此范围，mul 取积除255向下取整，gt 成立为255。xy 是两项输出，如 code:[["mul","t","a"],["add","v1","b"]],xy:["t","v2"]。每线须有不同点。成功保留 plotMethod。如要停用当前作品的程序，单交 rethink，用 basis:"work"，并在 rethink 内附 retirePlot:plotMethod.entry 和复盘依据。保留作品。借用已展开题可改填 plot:{from:题号,entry:plotMethod.entry,a,b}。已有作品须按改稿规则交 work 和 review，或对旧线稿用 revise 和 review。'
