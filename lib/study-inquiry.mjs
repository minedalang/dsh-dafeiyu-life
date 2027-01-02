// Life evaluates the substance. This boundary checks the declared unknown,
// the proposed way to test it, and the receipts attached to a real attempt.
import {isDeepStrictEqual} from 'node:util'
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


// A tool receipt proves only that operation. Drafting, copying a draft,
// opening a workspace and writing without reading/checking are not new
// observations. Keep them available for actual practice and route reuse.
const preparation=new Set(['sources.plan','project.write','workbench.copy','dsh.open','dsh.write','dsh.edit',
  'expression.draft','expression.withdraw','expression.discard','expression.finish'])
export const observationReceipt=r=>r?.received===true&&!preparation.has(r.tool)

// Compare the actual submitted sample, not its version, presentation fields
// or a different self-chosen threshold. A new independent measurement can
// have the same description. The visible history window is not a semantic
// duplicate detector or all-time research ledger.
export function researchProgress(step,prior,previous,receipts,previousEntry){
  if(!step.review)return false
  const fresh=(key,value)=>value!==undefined&&!previous.some(s=>isDeepStrictEqual(key(s),value))
  if(step.citation&&fresh(s=>s.citation,step.citation))return true
  if(receipts.some(r=>observationReceipt(r)&&r.entry>previousEntry))return true
  if(step.programEntry>previousEntry)return true
  if(step.timeline&&fresh(s=>s.timeline?.cues,step.timeline.cues))return true
  if(step.comparison&&fresh(s=>s.comparison&&[s.outline,s.sketch],[step.outline,step.sketch]))return true
  return Boolean(step.workSample&&step.textCheck&&fold(step.workSample.body)!==fold(prior.artifact?.body||'')&&
    fresh(s=>s.workSample&&fold(s.workSample.body),fold(step.workSample.body)))
}
