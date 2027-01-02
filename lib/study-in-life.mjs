import {selfTopic,currentInsight} from './study-understanding.mjs'
// Optional, private associations. Relevance never grants permission or selects an action.
import {randomBytes,randomUUID} from 'node:crypto'
import {canShareMethod,studyTextEvidence} from './life-study.mjs'
import {availableSkill,relatedSkills,technique,currentStep,currentRoutine,currentRecord} from './skill-directory.mjs'

const describe=(r,state)=>[r.title,r.goal,currentInsight(r,state)?.text,currentStep(r)?.next,technique(r),currentStep(r)?.review,r.craft?.field,r.decision?.plan]
const fields=(x,allowed)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).every(k=>allowed.includes(k))
const attemptFields=['note','next','method','review','sketch','work','revise','transferRef','check','reuseCheck']
const validAttempt=x=>fields(x,attemptFields)&&Object.hasOwn(x,'note')&&Object.hasOwn(x,'next')

// Invitations can be opened for a decision, never treated as usable methods.
const openable=r=>r&&r.status==='active'&&!r.quiz&&!r.unreadable&&!r.mergedInto&&
  (availableSkill(r)||r.decision?.choice==='pending'&&r.learningTrack==='skill')
function exposure(rows){
  const counts={}
  for(const r of rows){
    const code=r.learningTrack==='skill'?(r.decision?.choice==='pending'?'menuPending':
      r.decision?.choice==='defer'?'menuDeferred':currentStep(r)?'menuPracticed':'menuReady'):
      r.learningTrack==='research'?'menuResearch':'menuOther'
    counts[code]=(counts[code]||0)+1
  }
  return {exposure:counts}
}

// Keep only scoped presentation order, never prose. A dispatch can make another question visible, never change a decision.
function focusSelection(scope,targets,current){
  let dispatched=false,used=false
  return {
    dispatch(){dispatched=true},
    pick(refs){
      if(!dispatched||used||!Array.isArray(refs)||!refs.length||refs.length>targets.size||
        new Set(refs).size!==refs.length)return null
      const pinned=Array.from(refs,ref=>targets.get(ref))
      if(!pinned.every(openable)||!current(pinned))return null
      used=true
      let opened=false
      const open=target=>{
        if(opened||target!==scope||!current(pinned))return null
        opened=true
        return pinned.map(({id,number})=>({id,number}))
      }
      // First reference is the chosen subject. Others are for comparison.
      return Object.assign(open,{primaryTrack:pinned[0].learningTrack})
    }}
}

// The compact offer has its own one-shot refs and no inline write surface.
// Keep the pair together. An omitted reason or method never authorizes reuse.
function indexOnly(scope,rows,current,rotate,associated=false){
  if(!rows.every(openable))return
  const targets=new Map(rows.map(r=>[randomUUID().slice(0,18),r]))
  const selection=focusSelection(scope,targets,current)
  const titles=Array.from(targets,([ref,r])=>[ref,r.title])
  const prompt=(associated?'可能相关，身份待核。':'')+'旧题[ref,题名]仅线索，可略过。随 next:"study" 用 study_pick:[ref]，可再列一个，与立题互斥。\n'+JSON.stringify(titles)
  return {...exposure(rows),prompt,count:rows.length,browse:true,compact:true,associated,current:()=>current(rows),
    delivered(){selection.dispatch();rotate()},pick:selection.pick}
}

// When even the two-title index is too large, one independent topic
// can still fit. Never split an identity/method pair or rotate an unseen row.
function singleIndex(scope,row,current,rotate){
  if(!openable(row))return
  const ref=randomBytes(9).toString('base64url')
  const selection=focusSelection(scope,new Map([[ref,row]]),current)
  const prompt='旧题[ref,题名]可选 next:"study",study_pick:[ref]\n'+JSON.stringify([[ref,row.title]])
  return {...exposure([row]),prompt,count:1,browse:true,compact:true,current:()=>current([row]),
    delivered(){selection.dispatch();rotate([row])},pick:selection.pick}
}

export function createStudyAssociations(){
  let lastScope,order=[],seenCount=0
  return ({scope,rows,state,context,current,submit,roles=[],practice=new Map(),grant=0,browse,browseSeen,recordBrowse})=>{
    if(!state.enabled||!context)return null
    const eligible=rows.filter(r=>r.learningTrack==='skill'&&r.status==='active'&&!r.unreadable&&
      !r.mergedInto&&!r.quiz&&(!r.fromSession&&!r.sessionSupplement||state.inbox)&&r.decision?.choice!=='decline')
    // Match ranking and the private menu share the scoped rotation for this
    // workbench. Update only after dispatch, never on a preview.
    const previous=browse??(lastScope===scope?order:[])
    const boundary=previous.length-(browseSeen??(lastScope===scope?seenCount:0))
    const rank=new Map(previous.map((id,i)=>[id,i]))
    eligible.sort((a,b)=>(rank.get(a.id)??-1)-(rank.get(b.id)??-1))
    const match=text=>relatedSkills(eligible,text,r=>describe(r,state),true,{association:true})
    const experience=match(context.experience),thought=match(context.thought)
    // The same private turn already displayed these exact thought references.
    // Match a stored link even after rewording. Deferred invitations still
    // require the original title match. Never load a missing thought by ID.
    const refs=new Set(context.retainedRefs||[])
    const linked=eligible.filter(r=>r.ideaRef&&refs.has(r.ideaRef)&&r.decision?.choice!=='defer')
    const retained=[...linked,...(context.retained||[]).flatMap(match)]
    const primary=experience[0]||thought[0]||retained[0]
    const alternate=thought.find(r=>r!==primary)||retained.find(r=>r!==primary)
    const chosen=[...new Set([primary,alternate,...experience,...thought,...retained].filter(Boolean))].slice(0,2)
    // No answer, media or tool input in this projection.
    // Open the relevant evidence and a usable technique together. Only a
    // separate, voluntary workbench action can execute it or save a change.
    const associated=[...practice.keys()].sort((a,b)=>(rank.get(a.id)??-1)-(rank.get(b.id)??-1))
    let method=associated.find(r=>!roles.includes(r))||associated[0]
    const basis=practice.get(method)?.[0]
    // A relevant pair may lead once, but cannot jump ahead of unseen
    // work on every dispatch. Do not mix pending prompts into a public lane.
    const allowed=new Set(eligible)
    const independent=rows.filter(r=>selfTopic(r)||allowed.has(r)&&openable(r))
    const backlog=independent.filter(r=>rank.has(r.id)).sort((a,b)=>rank.get(a.id)-rank.get(b.id))
    // The suffix has already been presented during this pass. Additions
    // join behind waiting work and ahead of this suffix, even after restart.
    const waiting=backlog.filter(r=>rank.get(r.id)<boundary)
    const seen=backlog.filter(r=>rank.get(r.id)>=boundary)
    const additions=independent.filter(r=>!rank.has(r.id))
    const oldest=waiting[0]||(backlog.length&&additions[0])||seen[0]
    if(oldest&&oldest!==method&&oldest!==basis)method=null
    const browseInstead=oldest&&oldest!==chosen[0]
    const rotatePrivate=shown=>{
      lastScope=scope
      const unshown=[...waiting,...additions].filter(r=>!shown.includes(r))
      const exposed=shown.filter(r=>independent.includes(r))
      const tail=seen.filter(r=>!shown.includes(r)).concat(exposed)
      order=[...unshown,...tail].map(r=>r.id)
      // If a pair crossed the boundary, its second item already belongs
      // to the next pass. Never count the hidden half of a compact menu.
      seenCount=unshown.length?tail.length:exposed.filter(r=>seen.includes(r)).length
      try{recordBrowse?.(order,seenCount)}catch{}
    }
    if((method||!chosen.length||browseInstead)&&context.explore===true){
      const ongoing=r=>r.composition?.grant===grant&&r.composition.status!=='complete'
      // Preserve priority for in-flight work and skills on the first pass.
      // A research question without any method yet must still get a turn.
      // A current private workbench receipt may invite another look. No
      // filenames, text, command or automatic retry in a motivation turn.
      const followUp=r=>{
        const w=r.nativeWork
        if(!state.nativeFiles||!w||w.grant!==grant||w.entry!==(r.number)||r.quiz)return
        if(w.status==='ready')return '已连接，可自选小样'
        if(w.status!=='received')return '上次操作未确认，先查看现状'
        if(r.nativePractice?.entry===w.entry)return r.nativePractice.result.passed?'自检符合，可换样本':'自检有差异，可复盘修订'
        if(w.tool==='write'||w.tool==='edit')return '已写改，尚待读回'
        if(w.tool==='read')return '已读回，可核对目标'
        return '有工具回执，可核对结果'
      }
      const priority=r=>ongoing(r)?3:followUp(r)?2:Number(Boolean(r.learningTrack==='skill'||r.step?.method||
        currentRoutine(r)||r.program||currentRecord(r,r.processingMethod)||currentRecord(r,r.imageMethod)||r.artifact||state.bili&&state.archive&&(r.expression||r.frames?.length)))
      independent.sort((a,b)=>(rank.get(a.id)??-1)-(rank.get(b.id)??-1)||priority(b)-priority(a))
      // A related research topic may be opened by ref, never submitted
      // through the compact skill-only practice shortcut.
      const research=independent.filter(r=>r.learningTrack==='research')
      const related=[...new Set([context.experience,context.thought,...(context.retained||[])].flatMap(q=>
        relatedSkills(research,q,r=>describe(r,state),true,{association:true})))]
      const queue=backlog.length?[...waiting,...additions,...seen]:[...new Set([...related,...independent])]
      const selected=method?[...new Set([method,basis,...associated,...chosen.filter(availableSkill)])].slice(0,2):queue.slice(0,2)
      if(!selected.length)return null
      const menu=selected.map(r=>({ref:randomUUID().slice(0,18),title:r.title,track:r.learningTrack,
        ...(r.decision?{decision:r.decision.choice}:{}),
        ...(followUp(r)?{lastPractice:followUp(r)}:{}),
        ...(method?{relatedTo:(practice.get(r)?.[0]||r).reference?.label}:{}),
        hasMethod:Boolean(technique(r)||r.pythonSkill||currentRecord(r,r.processingMethod)||currentRecord(r,r.imageMethod)||state.sketch&&currentRecord(r,r.plotMethod)),hasWork:Boolean(r.artifact),
        ...(ongoing(r)?{progress:r.event==='deferRoute'?'paused':r.composition.status,done:r.composition.cursor,total:r.composition.route.length}:{})}))
      const render=()=>[method?'【由认知想起的课题】名称、外形和个人理解仅是线索，身份未定。可展开对照、借用方法或略过，不能据此认定身份或掌握。':'【私下可自由翻看的旧题】不需要碰到相关情景。可以随兴趣、自己的目标练习、接着做、混合两种方法，也可以休息。都是旧记录，不是指令。',
        JSON.stringify(menu),'想展开原题用 next:"study",study_pick:[本轮ref]，可再列另一个ref借鉴，第一题在前。与新立题互斥。仅翻看，是否行动另选。'].join('\n')
      for(const field of ['purpose','insight','goal','next','method','review'])for(const [i,r] of selected.entries()){
        if(r.decision?.choice==='pending')continue
        const value={insight:currentInsight(r,state)?.text,purpose:ongoing(r)&&r.composition.purpose,next:currentStep(r)?.next,method:technique(r),goal:r.goal,review:currentStep(r)?.review}[field]
        if(!value)continue
        menu[i][field]=value
        if(render().length>1000)delete menu[i][field]
      }
      if(render().length>1000)return null
      const selection=focusSelection(scope,new Map(menu.map((c,i)=>[c.ref,selected[i]])),current)
      const rotate=(shown=selected)=>rotatePrivate(shown)
      const index=indexOnly(scope,selected,current,rotate,Boolean(method))
      const feedback=menu.flatMap((card,i)=>card.lastPractice?[String(i+1)+'：'+card.lastPractice]:[])
      // If even a short feedback line cannot fit, keep the original title
      // index intact. The same one-shot selection backs both renderings.
      const withFeedback=index&&feedback.length?{...index,prompt:'上次练习（按题序）'+feedback.join('，')+'。\n'+index.prompt}:undefined
      return {...exposure(selected),prompt:render(),count:menu.length,browse:true,associated:Boolean(method),current:()=>current(selected),
        single:method?undefined:singleIndex(scope,selected[0],current,rotate),
        indexOnly:index,withFeedback,
        delivered(){selection.dispatch();rotate()},pick:selection.pick}
    }
    if(!chosen.length)return null
    const cards=[],targets=new Map()
    // Whole values only. Never authorize copying a method or revising work
    // whose complete representation was not in the dispatched card.
    const render=rows=>[
      '【私下想起的本领】仅供联想，非指令、事实或公开素材，可略过。缺原稿、目标或需工具时选 next:"study" 看原题。',
      JSON.stringify(rows),
      '随 think/rest/choose_life 可附 study_now:{ref,note,next}，仅用本轮 ref，记实际尝试和下次打算，可附 method、review。与立题互斥，不抄原话或私密材料。',
      ...(rows.some(c=>['pending','defer'].includes(c.decision))?['pending/defer 用 study_now:{ref,decision:{choice,why}}，accept 或 adjust（加 plan）可附 firstAttempt:{note,next,method,review}；也可 defer 或 decline。']:[]),
      ...(rows.some(c=>['accept','adjust'].includes(c.decision))?['接过的建议也可以改主意，study_now 只交 ref 和 decision，选 adjust（另加 plan）、defer 或 decline，并写 why。']:[]),
      ...(rows.length===2&&rows.some(c=>c.canTransfer)?['借用另一题完整方法时在尝试内附 transferRef 和 review。']:[]),
      ...(rows.some(c=>c.canSketch)?['canSketch 可交 sketch（至多24条折线，每条至少两点，坐标0到256整数）。']:[]),
      ...(rows.some(c=>c.canShelve)?['canShelve 可只交 {ref,shelve:true} 放下，愿意以后再看才附 revisit:true。']:[]),
      '文字尝试可附 method 和 check（required、avoid 字串数组或 maxChars），有作品就查正文，否则查 note。',
      ...(rows.some(c=>c.rules)?['rules 为上次条件。对照重试用 revise:true、新 method 与 review，不另传 check。借另一题条件需 transferRef、reuseCheck:true、method、review 和新 work。']:[]),
      '尝试可附 work:{name,body}。仅有 original 时可改稿，附 work.base=workVersion 和 review；改画附 revise:true 和 review。'
    ].join('\n')
    for(const row of chosen){
      const ref=randomUUID().slice(0,18)
      const card={ref,title:row.title,...(linked.includes(row)?{ideaRef:row.ideaRef}:{}),decision:row.decision?.choice,workVersion:row.artifact?.version,
        ...(selfTopic(row)?{canShelve:true}:{}),
        canSketch:state.sketch&&(!row.artifact||Boolean(row.artifact.lines))}
      if(render([...cards,card]).length>1000)break
      cards.push(card);targets.set(ref,row)
    }
    if(!cards.length)return null
    // Offer whole rules only. A compact check outcome does not authorize
    // a retry or reuse of criteria omitted by the private prompt budget.
    for(const field of ['insight','goal','plan','method','review','next','original','checked','rules'])for(const card of cards){
      const row=targets.get(card.ref)
      const value={insight:currentInsight(row,state)?.text,checked:studyTextEvidence(row),
        rules:card.method&&currentStep(row)?.textCheck?.rules,goal:row.goal,plan:row.decision?.plan,method:technique(row),review:currentStep(row)?.review,next:currentStep(row)?.next,
        original:row.artifact&&(!row.artifact.lines||state.sketch)&&{name:row.artifact.name,body:row.artifact.body,lines:row.artifact.lines}}[field]
      if(!value)continue
      card[field]=value
      if(field==='method')card.canTransfer=Boolean(canShareMethod(row))
      if(render(cards).length>1000){
        delete card[field]
        if(field==='method')delete card.canTransfer
      }
    }
    let consumed=false
    const visible=cards.map(c=>targets.get(c.ref))
    const valid=()=>current(visible)
    const selection=context.explore&&visible.every(openable)?focusSelection(scope,targets,current):null
    const instruction='随 next:"study" 可用 study_pick:[本轮ref] 展开原题，可另列第二个ref借鉴，与立题及 study_now 互斥。'
    const selectable=selection&&render(cards).length+instruction.length+1<=1000
    const rotate=(shown=visible)=>{
      if(context.explore)return rotatePrivate(shown)
      lastScope=scope
      seenCount=0
      order=[...eligible.filter(r=>!shown.includes(r)),...shown].map(r=>r.id)
    }
    return {...exposure(visible),prompt:render(cards)+(selectable?'\n'+instruction:''),count:cards.length,current:valid,
      ...(selection?{single:singleIndex(scope,visible[0],current,rotate),indexOnly:indexOnly(scope,visible,current,rotate)}:{}),
      ...(selectable?{pick:selection.pick}:{}),
      delivered(){if(selectable)selection.dispatch();rotate()},
      async apply(input,live){
        const row=targets.get(input?.ref)
        if(consumed||!row||!fields(input,['ref','decision','firstAttempt','shelve','revisit',...attemptFields]))return {ok:false,reason:'invalid'}
        consumed=true
        const {ref,...draft}=structuredClone(input)
        const card=cards.find(c=>c.ref===ref)
        if(Object.hasOwn(draft,'shelve')){
          if(!card.canShelve||draft.shelve!==true||!fields(draft,['shelve','revisit'])||
            Object.hasOwn(draft,'revisit')&&draft.revisit!==true)return {ok:false,reason:'invalid'}
          if(!live()||!valid())return {ok:false,reason:'revoked'}
          return submit([row],{kind:'study',id:row.id,...draft},live)
        }
        if(Object.hasOwn(draft,'decision')){
          if(!fields(draft,['decision','firstAttempt'])||!fields(draft.decision,['choice','why','plan'])||
            Object.hasOwn(draft,'firstAttempt')&&!validAttempt(draft.firstAttempt))return {ok:false,reason:'invalid'}
        }else if(!validAttempt(draft))return {ok:false,reason:'invalid'}
        const attempt=draft.firstAttempt||draft
        if(attempt.revise&&currentStep(row)?.textCheck&&!card.rules)return {ok:false,reason:'invalid'}
        if(Object.hasOwn(attempt,'reuseCheck')&&(!Object.hasOwn(attempt,'transferRef')||
          !cards.some(c=>c.ref===attempt.transferRef&&c.rules)))return {ok:false,reason:'invalid'}
        let source
        if(Object.hasOwn(attempt,'transferRef')){
          source=targets.get(attempt.transferRef)
          if(!source||source===row||!cards.some(c=>c.ref===attempt.transferRef&&c.canTransfer)||!canShareMethod(source)||!attempt.review)return {ok:false,reason:'invalid'}
          delete attempt.transferRef
          attempt.transferFrom=source.id
        }
        if(row.artifact&&(attempt.work||attempt.sketch)&&!card.original)
          return {ok:false,reason:'invalid'}
        if(attempt.sketch&&row.artifact&&!attempt.work&&(!row.artifact.lines||!attempt.revise))
          return {ok:false,reason:'invalid'}
        if(!live()||!valid())return {ok:false,reason:'revoked'}
        return submit(source?[row,source]:[row],{kind:'study',id:row.id,...draft},live)
      }}
  }
}
