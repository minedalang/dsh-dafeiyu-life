// Private, turn-local bindings over the existing adapters and project journal.
// A route is a proposal. Only its current step can reach an executor.
import {randomBytes} from 'node:crypto'
import {normalizeLifeAutonomyIntent,normalizeMemoryProvenance,AUTONOMY_AUTHORITIES} from './life-autonomy-contract.mjs'
import {validRoute} from './study-capabilities.mjs'
import {availableSkill} from './skill-directory.mjs'

const exact=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).every(k=>keys.includes(k))
const check=ok=>{if(!ok)throw Error('invalid')}
const resultCodes=['waiting','advance','complete','preview']
export function validComposition(row,safe){
  const c=row.composition
  if(c===undefined)return row.event!=='deferRoute'
  const paused=row.event==='deferRoute'
  if(row.event==='abandonRoute'||paused&&(!['advance','waiting'].includes(c?.status)||row.processingPreview))return false
  if(!exact(c,['entry','route','cursor','status','purpose','method','grant'])||!validRoute(c.route)||
    !Number.isSafeInteger(c.grant)||c.grant<0||!Number.isSafeInteger(c.entry)||c.entry!==row.number-Number(paused)||!resultCodes.includes(c.status)||
    !Number.isInteger(c.cursor)||c.cursor<0||c.cursor>c.route.length||
    (c.status==='complete')!==(c.cursor===c.route.length)||!safe(c.purpose,320)||
    c.method!==undefined&&!safe(c.method,320))return false
  const last=row.trials?.at(-1),advanced=['advance','complete'].includes(c.status)
  return !!last&&last.entry===c.entry&&last.received===advanced&&
    last.tool===c.route[c.cursor-Number(advanced)]&&
    (c.status==='preview')===Boolean(row.processingPreview)
}

// Called after preview resolution and expression material settlement, inside
// the original writer lock. No model-supplied success or next-step counter.
export function settleComposition(plan,entry){
  if(!plan||entry.event==='cancelProcessing')return
  const trial=entry.trials?.at(-1)
  check(trial&&trial.entry===plan.entry&&trial.tool===plan.route[plan.cursor])
  const cursor=plan.cursor+Number(trial.received)
  const status=entry.processingPreview?'preview':!trial.received?'waiting':
    cursor===plan.route.length?'complete':'advance'
  entry.composition={...plan,cursor,status}
}

function missing(tool,p){
  const stage=p.expression?.stage
  switch(tool){
    case 'sources.search':return !p.queries.length&&'queries'
    case 'video.subtitle':case 'video.watch':return !p.sources.some(s=>['video','subtitle'].includes(s.type))&&'video'
    case 'workbench.copy':return p.artifact&&'empty-project'
    case 'workbench.process':return !p.workRef&&'text-work'
    case 'vision.observe':case 'vision.locate':return !p.materials?.length&&'frame'
    case 'cognition.match':case 'cognition.compare':return !p.recognition?.subjects?.length&&'subjects'
    case 'canvas.draw':return !(p.candidate||p.materials?.some(m=>m.confirmed))&&'reference'
    case 'canvas.review':return !p.artifact?.lines&&'drawing'
    case 'canvas.validate':return !p.drawingSource&&'drawing-source'
    case 'expression.draft':return stage==='saved'?'finish':!p.materials?.length&&'frame'
    case 'expression.review':return !['draft','revise'].includes(stage)&&'draft'
    case 'expression.save':return stage!=='ready'&&'review'
    case 'expression.discard':return (!stage||stage==='saved')&&'draft'
    case 'expression.withdraw':case 'expression.finish':return stage!=='saved'&&'saved'
  }
}

export function compositionWindow(tools,safe,methods,grant){
  // Methods are projected from the current scoped directory. Only operator
  // names are borrowed. No prior arguments, credentials or callbacks survive.
  function expand(route){
    check(Array.isArray(route)&&route.length>0&&route.length<=8)
    const names=Array.from(route,step=>{
      if(typeof step==='string')return step
      check(exact(step,['from','number','step'])&&Number.isSafeInteger(step.step)&&step.step>0)
      const method=methods.find(m=>m.id===step.from&&m.number===step.number)
      return method?.route[step.step-1]
    })
    check(validRoute(names))
    return names
  }
  const bindings=new Map()
  function describe(p,row,processingGranted){
    if(!availableSkill(row)||!tools.names.length)return
    const ready=[],needs={}
    const allowed=name=>tools.available(name)&&(!['project.write','python.run'].includes(name)||!!p.project)&&(name!=='workbench.process'||processingGranted)
    for(const name of tools.names){
      if(!allowed(name))continue
      const need=missing(name,p)
      if(need)needs[name]=need
      else ready.push(name)
    }
    if(!ready.length&&!Object.keys(needs).length)return
    const ref=randomBytes(12).toString('base64url')
    const c=row.composition?.grant===grant?row.composition:undefined
    const source=normalizeMemoryProvenance({domain:'skill',source:'study-journal',
      authority:AUTONOMY_AUTHORITIES.memory,visibility:'private',eventRef:'study:'+row.id+':'+row.number,at:row.at})
    check(source)
    bindings.set(row.id,{ref,source,ready,row,allowed,previous:c})
    const previous=c&&{...c,...(row.event==='deferRoute'?{paused:true}:{}),route:c.route.map(name=>allowed(name)?name:null)}
    // The ref and the complete journal reference stay in this private offer.
    return {ref,ready,needs,previous}
  }
  function bind(p){
    if(!Object.hasOwn(p,'compose'))return {action:p}
    // Voluntary suspension keeps the last actual trial intact. Neither
    // control is a trial or a tool dispatch. A preview has its own decision.
    if(!Object.hasOwn(p,'use')){
      const b=bindings.get(p.id),a=p.compose
      check(b&&exact(p,['kind','id','compose'])&&p.kind==='study'&&exact(a,['ref','intent'])&&
        a.ref===b.ref&&exact(a.intent,['choice'])&&normalizeLifeAutonomyIntent(a.intent).ok&&
        ['advance','waiting'].includes(b.previous?.status)&&!b.row.processingPreview)
      if(a.intent.choice==='abandon')return {control:{event:'abandonRoute'}}
      check(a.intent.choice==='defer'&&b.row.event!=='deferRoute')
      return {control:{event:'deferRoute',composition:b.previous}}
    }
    check(exact(p,['kind','id','use','compose'])&&p.kind==='study'&&exact(p.use,['tool','input']))
    const b=bindings.get(p.id),a=p.compose
    check(b&&exact(a,['ref','intent','route'])&&a.ref===b.ref&&b.ready.includes(p.use.tool))
    const {row,source}=b
    check(source.eventRef==='study:'+p.id+':'+row.number&&source.at===row.at)
    check(exact(a.intent,['choice','purpose','method'])&&Object.entries(a.intent).every(([k,v])=>k==='choice'||safe(v,320)))
    const intent=normalizeLifeAutonomyIntent(a.intent)
    check(intent.ok)
    let route,cursor=0,purpose,method
    if(intent.choice==='continue'){
      const old=b.previous
      check(old&&old.status!=='complete'&&Object.keys(a.intent).length===1&&!Object.hasOwn(a,'route'))
      ;({route,cursor,purpose,method}=old)
    }else{
      check(['act','branch','change-method'].includes(intent.choice)&&intent.purpose)
      route=expand(a.route)
      purpose=intent.purpose
      method=intent.method
    }
    check(route[cursor]===p.use.tool&&route.slice(cursor).every(b.allowed))
    const plan={grant,entry:row.number+1,route,cursor,purpose,...(method?{method}:{})}
    return {action:{kind:p.kind,id:p.id,use:p.use},plan}
  }
  return {describe,bind}
}

export const compositionGuide='每个展开题的 capabilities 按当前授权和材料列出 ready 与尚需材料 needs，执行时仍复核。可以只用一步，或在 use:{tool,input} 旁附 compose:{ref:本题capabilities.ref,intent:{choice:"act",purpose,method?},route:[工具名,…]}，按自己的顺序列1至8步，首步须为本次 ready 工具。路线里也可用 {from,number,step} 引用本轮可复用方法的一步，从1计数，可重新排序或混合，仍填本题参数。只执行这一步。想看结果可在顶层给 next:"think"。下轮看 previous，cursor 是已收到结果的步数，advance 后重选参数，waiting 可重试或换法，preview 要单独保存或取消，complete 仅代表收到各步回执。接续用新 ref、intent:{choice:"continue"}，省略 route，use 填下一步。可用 change-method 或 branch 重新给目的和路线，或放下。对 advance 或 waiting 也可只交 kind、id 和 compose:{ref,intent:{choice:"defer"}} 暂停，或 abandon 结束路线，均不带 use。paused 继续时仍用新引用和 continue。路线不授予权限，不能自动执行。'
