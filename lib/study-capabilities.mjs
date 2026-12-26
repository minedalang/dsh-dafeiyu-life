// Adapters name operations, never credentials, paths or model-generated code.
// Inputs are rebound on every turn and pass through the original domain checks.
const adapters=[
  ['sources.plan','hint','抽象方向'],
  ['sources.search','search','{provider,index}'],
  ['video.subtitle','subtitle','视频条目序号'],
  ['video.watch','watch','视频条目序号'],
  ['gallery.collect','collect','近期分镜序号'],
  ['vision.observe','observe','{frame,label}'],
  ['vision.locate','locate','{frame}'],
  ['cognition.match','recognize','{subject}'],
  ['cognition.compare','verifyRecognition','{id,subject}'],
  ['canvas.draw','draw','{frame,base?}'],
  ['canvas.review','critique','{frame,base}'],
  ['canvas.validate','validateDrawing','{recent,base}'],
  ['workbench.copy','copyDraft','{kind,number}'],
  ...['draft','review','save','withdraw','discard','finish'].map(action=>
    ['expression.'+action,'expression',action==='draft'?'{frame,lettering,subject?,base?}':'{base}',action])
]
const known=new Set(adapters.map(([id])=>id))
const positive=x=>Number.isSafeInteger(x)&&x>0
const ensure=ok=>{if(!ok)throw Error('invalid')}
const fields=(x,keys)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).every(k=>keys.includes(k))
export const validRoute=route=>Array.isArray(route)&&route.length>0&&route.length<=8&&route.every(id=>known.has(id))
export const validTrials=rows=>Array.isArray(rows)&&rows.length<=8&&rows.every(r=>
  fields(r,['tool','entry','received'])&&known.has(r.tool)&&positive(r.entry)&&typeof r.received==='boolean')

export function studyCapabilities({providers,studio,drafts}){
  const offered=new Map(adapters.filter(([,key])=>{
    switch(key){
      case 'hint':case 'search':return providers.length>0
      case 'subtitle':return providers.includes('bili')
      case 'watch':return studio?.canWatch&&providers.includes('bili')
      case 'collect':return studio?.hasRecent
      case 'observe':return studio?.canObserve
      case 'locate':case 'recognize':case 'verifyRecognition':return studio?.canRecognize
      case 'draw':case 'critique':case 'validateDrawing':return studio?.canDraw
      case 'expression':return studio?.canMake
      case 'copyDraft':return drafts.size>0
      default:return false
    }
  }).map(([id,...spec])=>[id,spec]))
  const menu=[...offered].map(([id,[,shape]])=>id+' '+shape).join('；')
  function resolve(p,methods){
    if(!Object.hasOwn(p,'use'))return p
    ensure(fields(p,['kind','id','use'])&&p.kind==='study'&&positive(p.id))
    const a=p.use
    ensure(fields(a,['tool','input'])||fields(a,['from','number','step','input']))
    let tool=a.tool
    if(!tool){
      ensure(positive(a.from)&&positive(a.number)&&positive(a.step))
      tool=methods.find(r=>r.id===a.from&&r.number===a.number)?.route?.[a.step-1]
    }
    ensure(offered.has(tool)&&Object.hasOwn(a,'input'))
    const [key,,action]=offered.get(tool)
    if(action)ensure(fields(a.input,['base','frame','lettering','subject'])&&!Object.hasOwn(a.input,'action'))
    return {kind:'study',id:p.id,[key]:action?{...a.input,action}:a.input}
  }
  function record(p,row,result){
    if(!result.lookup||result.notCaptured)return
    const tool=[...offered].find(([, [key,,action]])=>Object.hasOwn(p,key)&&(!action||p[key]?.action===action))?.[0]
    if(!tool)return
    const received=result.lookup.status==='received'&&result.expression?.stage!=='revise'&&
      (tool!=='sources.plan'||Boolean(result.terms?.length))
    result.trials=[...(row?.trials||[]),{tool,entry:(row?.number||0)+1,received}].slice(-8)
  }
  function keep(row,steps){
    ensure(Array.isArray(steps)&&steps.length&&steps.length<=8)
    return steps.map((index,i)=>{
      ensure(positive(index)&&(!i||index>steps[i-1]))
      const receipt=row?.trials?.[index-1]
      ensure(receipt?.received&&offered.has(receipt.tool))
      return receipt.tool
    })
  }
  return {menu,resolve,record,keep,available:id=>offered.has(id)}
}
