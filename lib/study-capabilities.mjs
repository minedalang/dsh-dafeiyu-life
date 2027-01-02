import {randomBytes} from 'node:crypto'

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
  ['project.write','writeProject','{base,code?/edit?,files?/changes?,useWork?,from?}'],
  ['python.run','runPython','{base,code?/edit?,files?/changes?,useWork?,useOutputs?,from?,expected?}'],
  ...['open','read','write','edit','bash','pwsh','shell'].map(name=>['dsh.'+name,'native_'+name,name==='open'?'{base}':name==='write'?'{base,args,script?}':name==='read'?'{base,args,from?或check?或retry?或reuse?}':'{base,args}']),
  ['workbench.process','processWork','{workRef,steps或recipeRef,check,sourceRef?,bindings?,table?,preview?} 或 {workRef,previewRef,action}'],
  ['workbench.copy','copyDraft','{kind,number}'],
  ...['draft','review','save','withdraw','discard','finish'].map(action=>
    ['expression.'+action,'expression',action==='draft'?'{frame,lettering,subject?,base?,effects?}':'{base}',action])
]
const known=new Set(adapters.map(([id])=>id))
const positive=x=>Number.isSafeInteger(x)&&x>0
const ensure=ok=>{if(!ok)throw Error('invalid')}
const fields=(x,keys)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).every(k=>keys.includes(k))
export const validRoute=route=>Array.isArray(route)&&route.length>0&&route.length<=8&&Array.from(route).every(id=>known.has(id))
export const validTrials=rows=>Array.isArray(rows)&&rows.length<=8&&rows.every(r=>
  fields(r,['tool','entry','received'])&&known.has(r.tool)&&positive(r.entry)&&typeof r.received==='boolean')

export function studyCapabilities({providers,studio,drafts,processing,projects,native}){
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
      case 'writeProject':return projects?.available
      case 'runPython':return projects?.run
      case 'processWork':return processing?.available
      case 'copyDraft':return drafts.size>0
      default:return key.startsWith('native_')&&native?.available(key.slice(7))
    }
  }).map(([id,...spec])=>[id,spec]))
  const menu=[...offered].map(([id,[,shape]])=>id+' '+shape).join('；')
  // Only the displayed, current project can bind its own located region.
  // Handles expire with the offer, and are never stored in trials or recipes.
  const regions=new Map()
  function regionRefs(id,frame,subjects){
    if(!studio?.canRecognize||!positive(frame)||!subjects?.length)return undefined
    return subjects.map((_,index)=>{
      const ref=randomBytes(9).toString('base64url')
      regions.set(ref,{id,frame,subject:index+1})
      return ref
    })
  }
  function bindRegion(tool,id,input){
    if(!input||!Object.hasOwn(input,'subjectRef'))return input
    const {subjectRef,...args}=input
    const region=regions.get(subjectRef)
    ensure(region&&region.id===id&&!Object.hasOwn(args,'subject')&&!Object.hasOwn(args,'frame'))
    if(tool==='vision.observe'||tool==='expression.draft')return {...args,frame:region.frame,subject:region.subject}
    ensure(tool==='cognition.match'||tool==='cognition.compare')
    return {...args,subject:region.subject}
  }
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
    const input=bindRegion(tool,p.id,a.input)
    if(action)ensure(fields(input,['base','frame','lettering','subject','effects'])&&!Object.hasOwn(input,'action'))
    return {kind:'study',id:p.id,[key]:action?{...input,action}:input}
  }
  function record(p,row,result){
    if(!result.lookup||result.notCaptured)return
    const tool=[...offered].find(([, [key,,action]])=>Object.hasOwn(p,key)&&(!action||p[key]?.action===action))?.[0]
    if(!tool)return
    const received=result.lookup.status==='received'&&result.expression?.stage!=='revise'&&
      (tool!=='sources.plan'||Boolean(result.terms?.length))
    result.trials=[...(row?.trials||[]),{tool,entry:(row?.number||0)+1,received}].slice(-8)
  }
  // The recent gallery can expire before a later reflection. The existing
  // scoped frame and its successful receipt allow remembering the operation,
  // never re-collecting it or revealing the original query.
  const reviewable=(row,trial)=>offered.has(trial.tool)||Boolean(studio&&trial.received&&
    trial.tool==='gallery.collect'&&row.frames?.length&&row.status==='active'&&!row.quiz&&
    !['pending','defer','decline'].includes(row.decision?.choice))
  function keep(row,steps){
    ensure(Array.isArray(steps)&&steps.length&&steps.length<=8)
    return Array.from(steps,(index,i)=>{
      ensure(positive(index)&&(!i||index>steps[i-1]))
      const receipt=row?.trials?.[index-1]
      ensure(receipt?.received&&reviewable(row,receipt))
      return receipt.tool
    })
  }
  function evidence(row,shown,steps){
    keep(row,steps) // existing ordered, received and authorized checks
    return steps.map(index=>{
      const receipt=row.trials[index-1],visible=shown?.[index-1]
      ensure(visible?.entry===receipt.entry&&visible.tool===receipt.tool&&visible.received===true)
      return receipt
    })
  }
  return {menu,names:[...offered.keys()],regionRefs,resolve,record,keep,evidence,reviewable,available:id=>offered.has(id)}
}
