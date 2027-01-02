// Life evaluates the substance. This boundary checks the declared unknown,
// the proposed way to test it, and the receipts attached to a real attempt.
import {generalExperienceSourceSafe,privateLabelSafe} from './life-private-policy.mjs'

export const inquiryGuide='能直接答清就直接想明白，愿意可写入 current_thought，无需立题。要靠实作练成用 skill。只有现有知识不能解决才选 research，须附 inquiry:{gap,test}，分别写还缺什么证据、怎样验证或推翻猜想，各限180字。'
const text=x=>typeof x==='string'&&!!x.trim()&&x.length<=180&&generalExperienceSourceSafe(x)&&privateLabelSafe(x)
const fold=s=>s.normalize('NFKC').replace(/\s+/g,'').toLowerCase()
export function validInquiry(x){
  return x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).every(k=>k==='gap'||k==='test')&&
    text(x.gap)&&text(x.test)&&fold(x.gap)!==fold(x.test)
}
export function projectIssue({learningTrack,inquiry},attempt=false){
  if(learningTrack==='skill')return inquiry===undefined?'':'invalid'
  if(learningTrack!=='research')return 'track-needed'
  if(attempt)return 'evidence-needed'
  return validInquiry(inquiry)?'':'inquiry-needed'
}

// A plan, an alternative wording or a changed next step is not a result.
// Only inspect fields already validated against the current private offer.
export function researchProgress(step,shown,trialIndexes,previousEntry){
  if(!step.review)return false
  const previous=[shown.step,...(shown.recentAttempts||[])].filter(Boolean)
  if(previous.some(s=>fold(s.note)===fold(step.note)))return false
  const fresh=(key,value)=>value&&!previous.some(s=>JSON.stringify(s[key])===JSON.stringify(value))
  if(step.citation){
    const {url,...visible}=step.citation
    if(fresh('citation',visible))return true
  }
  // A saved paragraph is not in itself a check. A new measurement, a
  // checked work sample (incl. negative result), or a new received operation
  // can be discussed. A previous recipe or a search plan alone cannot.
  const trial=trialIndexes?.some(index=>{
    const receipt=shown.trials?.[index-1]
    return receipt?.received&&receipt.entry>previousEntry&&receipt.tool!=='sources.plan'
  })
  return Boolean(trial||fresh('timeline',step.timeline)||step.comparison&&fresh('sketch',step.sketch)||
    step.workSample&&step.textCheck&&fold(step.workSample.body)!==fold(shown.artifact?.body||''))
}
