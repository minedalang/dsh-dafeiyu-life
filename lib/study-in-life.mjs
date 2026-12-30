// Optional, private associations. Relevance never grants permission or selects an action.
import {randomUUID} from 'node:crypto'
import {canShareMethod} from './life-study.mjs'
import {relatedSkills,technique} from './skill-directory.mjs'

const describe=r=>[r.title,r.goal,r.step?.next,technique(r),r.step?.review,r.craft?.field,r.decision?.plan]
const fields=(x,allowed)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).every(k=>allowed.includes(k))
const attemptFields=['note','next','method','review','sketch','work','revise','transferRef']
const validAttempt=x=>fields(x,attemptFields)&&Object.hasOwn(x,'note')&&Object.hasOwn(x,'next')

// Keep only the last scope's order, never prose. No background events or saved
// state. A dispatch can make another question visible, never change a decision.
export function createStudyAssociations(){
  let lastScope,order=[]
  return ({scope,rows,state,context,current,submit})=>{
    if(!state.enabled||!context)return null
    const eligible=rows.filter(r=>r.learningTrack==='skill'&&r.status==='active'&&!r.unreadable&&
      !r.mergedInto&&!r.quiz&&(!r.fromSession||state.inbox)&&r.decision?.choice!=='decline')
    const match=text=>relatedSkills(eligible,text,describe,true)
    const experience=match(context.experience),thought=match(context.thought)
    const retained=(context.retained||[]).flatMap(match)
    const queue=new Map(eligible.filter(r=>r.decision?.choice!=='defer').map(r=>[r.id,r]))
    const waiting=[]
    if(lastScope===scope)for(const id of order)if(queue.has(id)){waiting.push(queue.get(id));queue.delete(id)}
    waiting.push(...queue.values())
    // Reserve one place per distinct source before considering secondary hits.
    const primary=experience[0]||thought[0]||retained[0]
    const alternate=thought.find(r=>r!==primary)||retained.find(r=>r!==primary)
    const chosen=[...new Set([primary,alternate,...experience,...thought,...retained,...waiting].filter(Boolean))].slice(0,2)
    if(!chosen.length)return null
    const targets=new Map()
    const cards=chosen.map(row=>{
      const ref=randomUUID().slice(0,18)
      targets.set(ref,row)
      return {ref,title:row.title,goal:row.goal,decision:row.decision?.choice,plan:row.decision?.plan,
        method:technique(row)||undefined,canTransfer:Boolean(canShareMethod(row)),review:row.step?.review,next:row.step?.next,
        test:row.craft?.test,variation:row.craft?.variation,
        workVersion:row.artifact?.version,canSketch:state.sketch&&(!row.artifact||Boolean(row.artifact.lines)),
        practiced:Boolean(row.step)}
    })
    const prompt=[
      '【私下想起的本领】下列原题和自己的做法仅供联想，可能无关，不是要求、公开素材或已核验的知识。眼前的经历有没有让你想试试另一种做法？也可略过。',
      JSON.stringify(cards),
      '若此刻已有决定或实际尝试，随 next 为 think、rest 或 choose_life 可附一个 study_now 对象，填本轮 ref。不与立题或深入独处同选。仅决定时填 decision:{choice,why}，choice 为 accept、adjust（再写 plan）、defer 或 decline。pending/defer 先自愿接受或调整，可在同一个对象附 firstAttempt:{note,next,method,review}。',
      ...(cards.length===2&&cards.some(c=>c.canTransfer)?['如果实际把另一题标为 canTransfer 的方法用到这次练习，可在尝试里附 transferRef（另一题本轮 ref），用 review 对照效果和局限。']:[]),
      '已开放的题直接在 study_now 填 note（这次实际尝试）、next（下次试什么），可附 method、review。若改进上次尝试，附 revise:true、review 和不同方法或新画稿。可在尝试中交 work:{name,body}，改稿须附 work.base 为 workVersion 和自评。canSketch 时可附 sketch（最多24条折线，每条至少两点，坐标0到256整数）。没做就不写练习，不抄原话或私密材料。想先查资料、看图或核对原稿可选 next:"study"。'
    ].join('\n')
    let consumed=false
    return {prompt,count:cards.length,current,
      delivered(){
        lastScope=scope
        order=[...waiting.filter(r=>!chosen.includes(r)),...chosen].map(r=>r.id)
      },
      async apply(input,live){
        const row=targets.get(input?.ref)
        if(consumed||!row||!fields(input,['ref','decision','firstAttempt',...attemptFields]))return {ok:false,reason:'invalid'}
        consumed=true
        const {ref,...draft}=structuredClone(input)
        if(Object.hasOwn(draft,'decision')){
          if(!fields(draft,['decision','firstAttempt'])||!fields(draft.decision,['choice','why','plan'])||
            Object.hasOwn(draft,'firstAttempt')&&!validAttempt(draft.firstAttempt))return {ok:false,reason:'invalid'}
        }else if(!validAttempt(draft))return {ok:false,reason:'invalid'}
        const attempt=draft.firstAttempt||draft
        let source
        if(Object.hasOwn(attempt,'transferRef')){
          source=targets.get(attempt.transferRef)
          if(!source||source===row||!canShareMethod(source)||!attempt.review)return {ok:false,reason:'invalid'}
          delete attempt.transferRef
          attempt.transferFrom=source.id
        }
        if(attempt.sketch&&row.artifact&&!attempt.work&&(!row.artifact.lines||!attempt.revise))
          return {ok:false,reason:'invalid'}
        if(!live()||!current())return {ok:false,reason:'revoked'}
        return submit(source?[row,source]:[row],{kind:'study',id:row.id,...draft},live)
      }}
  }
}
