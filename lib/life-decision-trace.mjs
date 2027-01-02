/**
 * A bounded local debugging journal for actual Life Agent turns. It does NOT
 * record prompts, model prose, UIDs, video identifiers, filenames or targets.
 * Account-scoped, read-only from the management console and not model memory.
 */
import {createHash,randomUUID} from 'node:crypto'
import {existsSync,lstatSync,mkdirSync,readFileSync,readdirSync,renameSync,rmSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {RUNTIME_LOG_RETENTION} from './runtime-log-retention.mjs'
import {validateLocalDataPath} from './storage-location.mjs'
import {trustedVideoVisionErrorCode} from './video-visual-failure.mjs'
import {projectLifeDecisionState} from './life-system-integration.mjs'
import {isContinuationStopReason} from './life-continuation.mjs'
import {sanitizeInnerLifeReceipt,instantThoughtCodes} from './life-inner-receipt.mjs'

const ID=/^[0-9a-f-]{36}$/i, SCOPE=/^[0-9a-f]{16}$/i
const ROOT='life-decision-traces', MAX_STEPS=96, MAX_RUNS=RUNTIME_LOG_RETENTION.traceMaxRuns, MAX_AGE=RUNTIME_LOG_RETENTION.traceDays*86400000
const TYPES=new Set(['start','candidate-scan','context-evidence','quota-reserved','video-round-feedback','video-visual-attempt','episode-context','video-comment-summary','model-call','model-choice','preflight','action-start','read-result','memory-projection','experience-yield','next-wake','action-result','delegation-result','event-settlement','journal','finish','error','blocked','candidate-detail','model-input','model-output','execution-plan','execution-result','event-resolution','unknown-stage'])
const cleanCode=value=>{
  const s=String(value??'').slice(0,64)
  return /^[a-z0-9][a-z0-9._-]*$/i.test(s)?s:'unclassified'
}
const OWNER_GATE_CODES=new Set(['eligible','not-checked','unknown','integration-paused','not-authorized','quiet-hours','cooldown','idle-considered-recently','daily-limit','source-used','disabled-or-offline','no-confirmed-chat-turn','owner-not-silent-long-enough','owner-contact-notification-pending'])
// Only the original readiness result is projected, never source keys or text.
export function ownerContactGateEvidence(readiness={}){
  const gate=(eligible,reason)=>eligible===true?'eligible':eligible!==false?'not-checked':OWNER_GATE_CODES.has(reason)&&reason!=='eligible'?reason:'unknown'
  return {ownerIdleGate:gate(readiness.idleEligible,readiness.reason),ownerSilenceGate:gate(readiness.silenceEligible,readiness.silenceReason),...(typeof readiness.dmIdleEligible==='boolean'?{ownerDmIdleGate:gate(readiness.dmIdleEligible,readiness.dmIdleReason)}:{})}
}
const sanitize=fields=>{
  const out={}
  for(const key of ['instantRef','actionRef','parentActionRef','previousInstantRef','retainedRef','selectionRef'])if(/^[a-f0-9]{16}$/.test(String(fields?.[key]||'')))out[key]=fields[key]
  // Model-declared sources have already been validated against the exact
  // private input in the planner; a slot replacement is never evidence.
  if(out.previousInstantRef&&fields?.semanticInstantRef===out.previousInstantRef&&out.instantRef!==out.previousInstantRef)out.semanticInstantRef=out.previousInstantRef
  if(out.instantRef&&!out.semanticInstantRef&&/^[a-f0-9]{16}$/.test(String(fields?.semanticEarlierRef||''))&&fields.semanticEarlierRef!==out.instantRef&&fields.semanticEarlierRef!==out.previousInstantRef)out.semanticEarlierRef=fields.semanticEarlierRef
  if(out.instantRef&&!out.semanticInstantRef&&!out.semanticEarlierRef&&/^[a-f0-9]{16}$/.test(String(fields?.semanticRetainedRef||'')))out.semanticRetainedRef=fields.semanticRetainedRef
  if(['study-request','study-tool'].includes(fields?.kind)&&
     typeof fields.studyRef==='string'&&/^[a-f0-9]{24}$/.test(fields.studyRef)&&
     typeof fields.operationRef==='string'&&/^[a-f0-9]{32}$/.test(fields.operationRef)&&
     Number.isSafeInteger(fields.studyBase)&&fields.studyBase>0){
    out.studyRef=fields.studyRef;out.operationRef=fields.operationRef;out.studyBase=fields.studyBase
  }
  if(fields?.kind==='study-entry'&&typeof fields.studyRef==='string'&&/^[a-f0-9]{24}$/.test(fields.studyRef)&&
     Number.isSafeInteger(fields.studyEntry)&&fields.studyEntry>0){
    out.studyRef=fields.studyRef;out.studyEntry=fields.studyEntry
  }
  if(['choice','motivation','experience','solitude','episode-choice'].includes(fields?.phase))out.phase=fields.phase
  if(instantThoughtCodes.has(fields?.instantThought))out.instantThought=fields.instantThought
  if(['instant','retained','not-proposed','reference-rejected'].includes(fields?.thoughtLink))out.thoughtLink=fields.thoughtLink
  // Digests are generated from random per-input aliases, not thought IDs or
  // content; reuse the existing 30-entry diagnostic list ceiling.
  if(Array.isArray(fields?.thoughtRefs))out.thoughtRefs=fields.thoughtRefs.filter(x=>typeof x==='string'&&/^[a-f0-9]{16}$/.test(x)).slice(0,30)
  if(['instant','retained'].includes(out.thoughtLink)&&typeof fields?.thoughtLinkRef==='string'&&/^[a-f0-9]{16}$/.test(fields.thoughtLinkRef))out.thoughtLinkRef=fields.thoughtLinkRef
  for(const key of ['ownerIdleGate','ownerSilenceGate','ownerDmIdleGate'])if(OWNER_GATE_CODES.has(fields?.[key]))out[key]=fields[key]
  for(const key of ['action','result','code','reason','mode','trigger','tool','state','origin','layer','reservationReason','latestOutcome','kind','platform','selection','modelScene','modelValidity','delivery','eventStatus','restReasonCode']){
    if(Object.hasOwn(fields||{},key))out[key]=cleanCode(fields[key])
  }
  for(const key of ['episodeCount','episodeOffered','todos','cues','intentions','opportunities','social','video','reflection','dynamic','eventCount','charged','waiting','review','provided','picked','reviewed','wanted','passed','insufficient','reviewRejected','proposed','approved','blocked','verified','unverified','ageMinutes','menuCount','reasonChars','targetCount','candidateCount','eventAgeMinutes','observations','verifiedDiscussionExcerpts','episodeStepsUsed','visionBoardsTotal','visionBoardsFailed']){
    if(Number.isSafeInteger(fields?.[key])&&fields[key]>=0)out[key]=Math.min(10000,fields[key])
  }
  // Lengths are safe numeric metadata; a 10k clamp hid real prompt sizes.
  for(const key of ['inputChars','outputChars','voiceChars'])
    if(Number.isSafeInteger(fields?.[key])&&fields[key]>=0)out[key]=fields[key]
  // Copy only a closed set of numeric lengths, never arbitrary diagnostics.
  if(fields?.budget&&Number.isSafeInteger(out.inputChars)){
    const parts=['voice','material','study','skills','menu','selection','other']
    const b=fields.budget
    if(parts.every(k=>Number.isSafeInteger(b[k])&&b[k]>=0)&&parts.reduce((n,k)=>n+b[k],0)===out.inputChars){
      out.budget=Object.fromEntries(parts.map(k=>[k,b[k]]))
      if(Number.isSafeInteger(b.target)&&b.target>0)
        Object.assign(out.budget,{target:b.target,over:Math.max(0,out.inputChars-b.target)})
    }
  }
  // Simulated role state actually supplied to a model, not a personal mood,
  // private exchange, history, or an inferred explanation of its decision.
  const lifeState=fields?.lifeState
  if(['current','disabled','unavailable'].includes(lifeState?.status)){
    out.lifeState={status:lifeState.status}
    if(lifeState.status==='current'){
      for(const key of ['energy','curiosity','sociality']){
        const n=lifeState[key]
        if(Number.isInteger(n)&&n>=0&&n<=100)out.lifeState[key]=n
      }
      const layers=projectLifeDecisionState({layers:lifeState.layers}).layers
      if(layers)out.lifeState.layers=layers
    }
  }
  if(Object.hasOwn(out,'restReasonCode')&&!['need-rest','not-now','not-interested','need-evidence','avoid-disturb','no-priority'].includes(out.restReasonCode))delete out.restReasonCode
  if(typeof fields?.latestPickedKnown==='boolean')out.latestPickedKnown=fields.latestPickedKnown
  if(typeof fields?.commentOffered==='boolean')out.commentOffered=fields.commentOffered
  for(const key of ['metadataVerified','descriptionAvailable','recentReadNovel'])
    if(typeof fields?.[key]==='boolean')out[key]=fields[key]
  if(Object.hasOwn(fields||{},'visualStatus'))out.visualStatus=cleanCode(fields.visualStatus)
  if(ID.test(String(fields?.visualDiagnosticRef||'')))out.visualDiagnosticRef=fields.visualDiagnosticRef
  const visionFailureCode=trustedVideoVisionErrorCode(fields?.visionFailureCode)
  if(visionFailureCode)out.visionFailureCode=visionFailureCode
  if(['reused-memory','reused-cache','new-overview','new-focus-evidence','retry-after-failure'].includes(fields?.attemptKind))
    out.attemptKind=fields.attemptKind
  if(['not-invoked','cache-hit-reported','analysis-reported','attempt-reported','unknown'].includes(fields?.modelRun))
    out.modelRun=fields.modelRun
  if(['not-run','verified','unverified'].includes(fields?.verification))
    out.verification=fields.verification
  if(Object.hasOwn(fields||{},'commentNotOfferedCode')) {
    const reason=cleanCode(fields.commentNotOfferedCode)
    if(['offered','no-verified-public-evidence','comment-permission-off',
      'comment-quota-off','missing-verified-title','episode-or-write-aftercare'].includes(reason))
      out.commentNotOfferedCode=reason
  }
  if(typeof fields?.newEvidence==='boolean')out.newEvidence=fields.newEvidence
  if(typeof fields?.reasonProvided==='boolean')out.reasonProvided=fields.reasonProvided
  for(const key of ['promptHash','targetRef','sourceRef','actionRef']){
    if(typeof fields?.[key]==='string'&&/^[a-f0-9]{16}$/.test(fields[key]))out[key]=fields[key]
  }
  // Code-only representations: no model prompt, private messages, UIDs, BVIDs,
  // freeform model rationale, addresses or usernames in ordinary Life traces.
  for(const key of ['menuActions','contextSources']){
    if(Array.isArray(fields?.[key]))out[key]=[...new Set(fields[key].map(cleanCode))].slice(0,30)
  }
  if(['selection-reader-timeout','selection-ledger-busy','selection-ledger-unavailable','selection-ledger-missing','account-not-ready'].includes(fields?.selectionLedgerCode))
    out.selectionLedgerCode=fields.selectionLedgerCode
  if(typeof fields?.modelCallMs==='number'&&Number.isFinite(fields.modelCallMs))out.modelCallMs=Math.max(0,Math.min(600000,Math.round(fields.modelCallMs)))
  if(Array.isArray(fields?.eventRefs))out.eventRefs=fields.eventRefs.filter(x=>typeof x==='string'&&/^[a-f0-9]{16}$/.test(x)).slice(0,4)
  if(Number.isSafeInteger(fields?.httpStatus)&&fields.httpStatus>=100&&fields.httpStatus<=599)out.httpStatus=fields.httpStatus
  if(Number.isSafeInteger(fields?.platformCode)&&fields.platformCode!==0&&Math.abs(fields.platformCode)<=99999)out.platformCode=fields.platformCode
  return out
}
/** A trace can remain running *after* Life granted a short-lived proof.
 * Only the execution receipt closes the trace. Do not label that as a crash.
 * A stale approval is unresolved evidence, never permission to resend.
 */
export function lifeTracePresentation(row,at=Date.now()){
  const steps=Array.isArray(row?.steps)?row.steps:[]
  const has=(type,pred=()=>true)=>steps.some(s=>s?.type===type&&pred(s))
  if(row?.state==='running'){
    if(has('execution-plan',s=>s.action==='act'&&s.delivery==='approval-only'))
      return at-Math.max(Number(row.updatedAt)||0,Number(row.at)||0)>5*60_000
        ?'approval-unsettled':'approval-pending'
    if(has('model-call'))return at-Math.max(Number(row.updatedAt)||0,Number(row.at)||0)>10*60_000
      ?'decision-unsettled':'decision-running'
    return 'decision-running'
  }
  // The presentation and the explanation must share one terminal judgment.
  // In particular, an older success must not mask a later unknown outcome.
  const category=lifeTraceExplanation(row,at).category
  if(category==='result-uncertain'||category==='mixed-outcomes')return 'result-uncertain'
  if(category==='platform-verified')return 'platform-verified'
  if(category==='action-verified')return 'action-verified'
  if(row?.state==='error'||row?.state==='failed')return 'failed'
  if(row?.state==='blocked')return 'blocked'
  return 'decision-finished'
}
/**
 * Read-only owner-facing interpretation of the existing, account-scoped trace.
 * This is not a second decision/receipt ledger. All values are finite enums;
 * neither a model's freeform reason nor a target identifier is projected.
 * A model choice proves only a choice, never execution or platform delivery.
 */
const TRACE_CHOICE_OK=new Set(['valid','model-accepted'])
const acceptedTraceChoice=choice=>Boolean(choice&&(TRACE_CHOICE_OK.has(choice.code)||
  choice.modelScene==='life-continuation'&&(choice.action==='stop'&&isContinuationStopReason(choice.code)||
    choice.action==='write_bundle'&&choice.code==='valid-bundle')))
const TRACE_REST_CODES=new Set(['need-rest','not-now','not-interested','need-evidence','avoid-disturb','no-priority'])
const TRACE_COMMENT_CODES=new Set(['offered','no-verified-public-evidence','comment-permission-off',
  'comment-quota-off','missing-verified-title','episode-or-write-aftercare'])
const TRACE_BLOCK_CATEGORIES=new Map([
  ['life-resource-deferred','resource-deferred'],['life-cross-channel-rest','resource-deferred'],
  ['life-choice-in-progress','reservation-held'],['life-choice-review-required','reservation-held'],
  ['visual-read-in-progress','reservation-held'],['visual-lease-busy','reservation-held'],
  ['life-willingness-quota','budget-deferred'],['global-quota','budget-deferred'],
  ['quota','budget-deferred'],['social-quota','budget-deferred'],
  ['metadata-rate-limited','platform-rate-limit'],['platform-rate-limit','platform-rate-limit'],
  ['metadata-read-busy','reservation-held'],['metadata-account-unavailable','account-unavailable'],
  ['life-account-changed','account-unavailable'],['account-not-ready','account-unavailable'],
  ['model-backoff','model-unavailable'],['model-call-failed','model-unavailable'],
  ['life-continuation-model-unavailable','model-unavailable'],['life-willingness-unavailable','model-unavailable'],
  ['life-context-unavailable','evidence-insufficient'],['no-verified-public-evidence','evidence-insufficient'],
  ['comment-permission-off','permission-blocked'],['comment-quota-off','budget-deferred'],
  ['network-backoff','network-deferred'],['dns-backoff','network-deferred']
])
const traceBlockCategory=code=>{
  if(TRACE_BLOCK_CATEGORIES.has(code))return TRACE_BLOCK_CATEGORIES.get(code)
  if(typeof code!=='string')return 'technical-blocked'
  if(/^(?:permission-|.*-permission-denied|authorization-)/.test(code))return 'permission-blocked'
  if(/^(?:quota-|.*-quota-exhausted|read-budget-)/.test(code))return 'budget-deferred'
  if(/^(?:metadata-|read-)/.test(code))return 'read-unavailable'
  return 'technical-blocked'
}
// A separate bounded tail preserves actual late receipts without changing the
// legacy first-96 detail contract. No model prose or target identifiers.
// Keep every model-input boundary, including inputs without offered aliases,
// so a late choice cannot be attributed to an earlier unrelated input.
// choiceEvidenceVersion distinguishes new tails from older partial projections.
const commentObservationRun=row=>['comment-accepted','comment-public-check','comment-confirmed'].includes(row?.trigger)
const continuityEvent=e=>e?.type==='context-evidence'&&['instant-thought','instant-thought-repeat','instant-thought-relation','thought-save-choice','free-motivation','local-practice','study-window','study-request','study-tool','study-in-life','study-motivation','study-coverage','study-selection','study-outcome','study-thought','study-progress','study-composition','study-processing','study-lookup','study-direction','study-memory','study-entry','study-decision','study-cognition','expression-material','free-private-feeling','ordinary-private-feeling','inner-private-feeling','owner-private-feeling','continuation-private-feeling','todo-private-feeling','action-private-feeling','retained-thoughts','retained-thought-lifecycle','retained-thought-relation','video-selection'].includes(e.kind)||
  ['model-choice','action-result','execution-result','experience-yield','memory-projection','action-start','blocked','error','finish'].includes(e?.type)||
  e?.type==='model-input'||e?.type==='model-output'&&e.modelScene==='life-motivation'
const compactEvent=e=>({at:e.at,type:e.type,
  ...(['vision_incomplete','vision_unavailable','analyzed','cached','no_frames'].includes(e.visualStatus)?{visualStatus:e.visualStatus}:{}),
  ...sanitize(Object.fromEntries(Object.entries(e).filter(([k])=>['action','code','kind','result','state','modelScene','delivery','reason','selection','origin','restReasonCode','reasonProvided','instantThought','instantRef','actionRef','parentActionRef','previousInstantRef','semanticInstantRef','semanticEarlierRef','semanticRetainedRef','retainedRef','selectionRef','targetRef','phase','thoughtLink','thoughtLinkRef','thoughtRefs','studyRef','operationRef','studyBase','studyEntry','observations','newEvidence','promptHash','contextSources','provided','ageMinutes','inputChars','outputChars','voiceChars','budget','visionFailureCode','visionBoardsTotal','visionBoardsFailed'].includes(k))))})
export function projectLifeContinuity(row){
  const prefix=Array.isArray(row?.steps)?row.steps:[]
  const tail=Array.isArray(row?.continuityTail)?row.continuityTail.filter(continuityEvent).slice(-MAX_STEPS).map(compactEvent):[]
  return {events:[...prefix.filter(continuityEvent).map(compactEvent),...tail],...(tail.length&&row.flowVersion===1?{tailCount:tail.length}:{}),legacy:row?.flowVersion!==1,
    incomplete:row?.continuityTailTruncated===true||row?.flowVersion!==1&&(row?.detailTruncated===true||prefix.length>=MAX_STEPS)}
}
// Count only committed changes visible in the bounded, same-account trace.
// A missing summary must not be presented as zero events or a lifetime count.
export function thoughtActivity(runs){
  const result={runs:runs.length,partial:false,retained:0,revised:0,released:0}
  for(const {thoughtFlow} of runs){
    if(!Array.isArray(thoughtFlow?.events)){result.partial=true;continue}
    if(thoughtFlow.incomplete||thoughtFlow.legacy)result.partial=true
    for(const event of thoughtFlow.events){
      if(event?.type==='context-evidence'&&event.kind==='retained-thought-lifecycle'&&
         ['retained','revised','released'].includes(event.code)&&/^[a-f0-9]{16}$/.test(event.retainedRef))
        result[event.code]++
    }
  }
  return result
}

// Owner-only projection. A shared subject, adjacent event, or supplied
// context is never a declared link. Match only within one complete run.
export function thoughtOutcomes(rows,runs){
  const byRef=new Map(rows.map(row=>[row.ref,{...row,outcomes:[],formation:[]}]))
  let incomplete=false
  for(const {thoughtFlow:flow} of runs){
    if(!flow||flow.incomplete){incomplete=true;continue}
    // Only committed lifecycle events for a currently retained row. Do not return
    // the old text, instant identifier, action identifiers or the released rows.
    for(const e of flow.events){
      if(e.type!=='context-evidence'||e.kind!=='retained-thought-lifecycle'||!['retained','revised'].includes(e.code))continue
      const row=byRef.get(e.retainedRef)
      if(!row||!Number.isSafeInteger(e.at)||e.at<row.createdAt)continue
      row.formation.push({at:e.at,code:e.code,fromInstant:!!e.instantRef})
    }
    const choices=new Map()
    for(const e of flow.events)if(e.type==='model-choice'&&e.actionRef)
      choices.set(e.actionRef,choices.has(e.actionRef)?null:e)
    for(const c of choices.values()){
      if(!acceptedTraceChoice(c)||c.thoughtLink!=='retained'||!c.action||!Number.isSafeInteger(c.at))continue
      const row=byRef.get(c.retainedRef)
      if(!row||c.at<row.createdAt)continue
      const results=new Map()
      for(const e of flow.events.slice(flow.events.indexOf(c)+1)){
        if(!['action-result','execution-result'].includes(e.type)||e.action!==c.action||
            !Number.isSafeInteger(e.at)||e.at<c.at||!e.actionRef)continue
        const focus=e.action==='focus_video'&&e.parentActionRef===c.actionRef&&
          !choices.has(e.actionRef)&&e.result==='focused-visual-read-verified'
        if(e.actionRef!==c.actionRef&&!focus)continue
        if(results.get(e.actionRef)?.type!=='execution-result'||e.type==='execution-result')
          results.set(e.actionRef,{type:e.type,at:e.at,result:e.result,delivery:e.delivery})
      }
      row.outcomes.push({at:c.at,action:c.action,receipts:[...results.values()]})
    }
  }
  return {incomplete,rows:[...byRef.values()].map(({ref,outcomes,formation,...row})=>({...row,formation:formation.sort((a,b)=>b.at-a.at),outcomes:outcomes.sort((a,b)=>b.at-a.at)}))}
}
export function lifeTraceExplanation(row,at=Date.now()){
  const steps=[...(Array.isArray(row?.steps)?row.steps.slice(-MAX_STEPS):[]),...(Array.isArray(row?.continuityTail)?row.continuityTail:[])]
  const lastIndex=type=>steps.findLastIndex(s=>s?.type===type)
  const last=type=>{const i=lastIndex(type);return i<0?null:steps[i]}
  const choiceAt=lastIndex('model-choice'),choice=choiceAt<0?null:steps[choiceAt]
  const receiptAt=Math.max(lastIndex('execution-result'),lastIndex('action-result'))
  const receipt=receiptAt>choiceAt&&receiptAt>=0?steps[receiptAt]:null
  const exec=receipt?.type==='execution-result'?receipt:
    steps.slice(choiceAt+1).reverse().find(s=>s?.type==='execution-result')||null
  const tail=type=>steps.slice(choiceAt+1).reverse().find(s=>s?.type===type)||null
  const final=last('finish'),blocked=tail('blocked'),error=tail('error')
  // Episode choices already passed their own parser. Its existing stop reason
  // and bundle codes are successful decisions, not validation failures.
  const validChoice=acceptedTraceChoice(choice)
  const commentStep=steps.slice().reverse().find(s=>s?.type==='model-call'&&
    (typeof s.commentOffered==='boolean'||TRACE_COMMENT_CODES.has(s.commentNotOfferedCode)))
  const commentOpportunity=commentStep?.commentOffered===true?'offered':
    TRACE_COMMENT_CODES.has(commentStep?.commentNotOfferedCode)?commentStep.commentNotOfferedCode:'unknown'
  const restReason=validChoice&&TRACE_REST_CODES.has(choice.restReasonCode)?choice.restReasonCode:'none'
  // Child read receipts are useful even when the outer Episode is only a local control result.
  // Match the immediately preceding read-yield; never treat a memory enqueue as delivery.
  const progress={discussionReads:0,discussionEntries:0,newEvidenceReads:0,memoryQueued:0,continuationError:''}
  for(const [i,step] of steps.entries()){
    if(step.type==='action-result'&&step.action==='inspect_video_discussion'&&step.result==='verified-discussion-read'){
      const prior=steps.slice(0,i).findLast(x=>['experience-yield','action-result','model-choice'].includes(x.type))
      if(prior?.type==='experience-yield'&&prior.kind==='discussion'){
        progress.discussionReads++;progress.discussionEntries+=Number.isSafeInteger(prior.observations)?prior.observations:0
        if(prior.newEvidence===true)progress.newEvidenceReads++
      }
    }
    if(step.type==='memory-projection'&&step.state==='queued')progress.memoryQueued++
    if(step.type==='journal'&&['continuation-verified','continuation-stopped'].includes(step.code)&&['invalid-model-output','model-unavailable'].includes(step.reason))progress.continuationError=step.reason
  }
  const base={version:1,progress,phase:'unresolved',category:'evidence-unresolved',actor:'unknown',proof:'none',
    hasChoice:!!choice,hasExecutionReceipt:!!exec,commentOpportunity,restReason}
  const result=(category,phase,actor,proof)=>({...base,category,phase,actor,proof})
  if(row?.state==='finished'&&commentObservationRun(row)&&exec){
    if(exec.delivery==='public-observed'&&exec.result==='verified')return result('comment-public-observed','settled','platform','public-readback')
    if(['platform-accepted','platform-confirmed'].includes(exec.delivery))return result('comment-submission-accepted','settled','platform','submission-receipt')
    return result('comment-public-unverified','settled','system','public-readback')
  }
  const presentation=row?.state==='running'?lifeTracePresentation(row,at):''
  if(row?.state==='running'){
    if(exec)return result('receipt-unsettled','unresolved','system','local-receipt')
    if(presentation==='approval-pending')return result('approval-pending','execution','life','model-choice')
    if(presentation==='approval-unsettled')return result('approval-review-required','unresolved','system','technical-status')
    if(presentation==='decision-unsettled')return result('decision-review-required','unresolved','system','technical-status')
    if(tail('model-call')?.action==='life-continuation'&&!tail('blocked')&&!tail('error'))return result('decision-in-progress','decision','system','model-choice')
    if(tail('action-start')||tail('execution-plan'))return result('execution-in-progress','execution','system','model-choice')
    if(validChoice)return result('choice-awaiting-result','decision','life','model-choice')
    return result('decision-in-progress','decision','system','none')
  }
  // A run can contain several separate actions without per-child receipt IDs.
  // Any uncertain side effect or conflicting terminal events must override a
  // verified sibling; do not claim the entire run was platform successful.
  const terminalSteps=steps.filter(s=>['execution-result','action-result'].includes(s?.type))
  // dev.11: only an explicit, sanitized child-action reference may join two
  // receipts. The old rows have no reference and remain conservatively mixed.
  // A shared decision id is NOT sufficient for identifying two physical sends.
  const fullyCorrelated=terminalSteps.length>0&&terminalSteps.every(s=>/^[a-f0-9]{16}$/.test(s?.actionRef||''))
  if(fullyCorrelated){
    const groups=new Map()
    for(const step of terminalSteps){
      const group=groups.get(step.actionRef)||[]
      group.push(step);groups.set(step.actionRef,group)
    }
    const statuses=[...groups.values()]
    if(statuses.some(group=>group.some(s=>s.result==='uncertain'||s.delivery==='outcome-unknown')||
      new Set(group.map(s=>s.result)).size>1))
      return result('result-uncertain','unresolved','system','technical-status')
    const failed=statuses.some(group=>group.some(s=>['failed','not-sent','invalid-decision'].includes(s.result)))
    const verified=statuses.some(group=>group.some(s=>s.result==='verified'))
    // A later uncertainty or terminal host failure cannot be erased by a
    // matching pair of earlier receipts with the same action reference.
    if(final?.result==='action-outcome-unknown')
      return result('result-uncertain','unresolved','system','technical-status')
    if(verified&&(row?.state==='error'||row?.state==='failed'||row?.state==='blocked'||
      steps.slice(receiptAt+1).some(s=>['error','blocked'].includes(s?.type))))
      return result('mixed-outcomes','unresolved','system','technical-status')
    if(verified&&(failed||statuses.some(group=>!group.every(s=>s.result==='verified'))))
      return result('mixed-outcomes','unresolved','system','technical-status')
    // Only receipt-backed action(s) prove platform delivery. A local summary
    // with matching result text is NOT another platform receipt.
    if(verified&&!steps.slice(receiptAt+1).some(s=>['error','blocked'].includes(s?.type))){
      const allPlatform=statuses.every(group=>group.some(s=>s.type==='execution-result'&&
        s.result==='verified'&&s.delivery==='platform-confirmed'))
      return allPlatform?result('platform-verified','settled','platform','platform-receipt'):
        result('local-result-unverified','unresolved','system','local-receipt')
    }
  }
  const uncertain=terminalSteps.some(s=>s.result==='uncertain'||s.delivery==='outcome-unknown')
  const hasVerified=terminalSteps.some(s=>s.result==='verified')
  const hasFailed=terminalSteps.some(s=>['failed','not-sent','invalid-decision'].includes(s.result))
  const resultAt=Math.max(lastIndex('execution-result'),lastIndex('action-result'))
  const hasLaterBlock=steps.some((s,i)=>i>resultAt&&['error','blocked'].includes(s?.type))
  if(uncertain||exec&&receipt?.type==='action-result'&&receipt.result!==exec.result)
    return result('result-uncertain','unresolved','system','technical-status')
  if((hasVerified&&hasFailed)||(hasVerified&&hasLaterBlock))
    return result('mixed-outcomes','unresolved','system','technical-status')
  // Different terminal action and execution results cannot be joined into
  // one success. An older verified child must not mask a later failed child.
  if(exec&&receipt?.type==='action-result'&&receipt.result!==exec.result)
    return result('result-uncertain','unresolved','system','technical-status')
  // A known unknown external side effect outranks an earlier local read or
  // model choice. Never make it eligible for a resend via a diagnostic label.
  if(exec?.result==='uncertain'||exec?.delivery==='outcome-unknown'||
    receipt?.result==='uncertain'||final?.result==='action-outcome-unknown')
    return result('result-uncertain','unresolved','system','technical-status')
  // A local resume receipt settles only entry to the Episode, not the next
  // model call. Never mask an actual uncertain or verified external write.
  if(progress.continuationError==='model-unavailable'&&exec?.result==='episode-considered'&&!hasVerified)
    return result('model-unavailable','unresolved','system','technical-status')
  if(exec?.result==='verified'&&exec?.delivery==='platform-confirmed')
    return result('platform-verified','settled','platform','platform-receipt')
  if(exec?.result==='verified')return result('action-verified','settled','system','local-receipt')
  if(exec?.result==='delegated'||exec?.delivery==='delegated-not-confirmed')
    return result('delegated-unconfirmed','execution','system','local-receipt')
  if(exec?.delivery==='host-queued-not-delivered')
    return result('host-queued','execution','system','local-receipt')
  if(choice&&!validChoice||exec?.result==='invalid-decision'||
    final?.result==='invalid-decision'||tail('preflight')?.state==='denied')
    return result('invalid-decision','settled','system','technical-status')
  if(error||row?.state==='error'||row?.state==='failed'){
    const code=error?.code||final?.code
    return result(['model-call-failed','life-willingness-unavailable'].includes(code)?'model-unavailable':'technical-error',
      'unresolved','system','technical-status')
  }
  if(blocked&&(row?.state==='blocked'||!exec))
    return result(traceBlockCategory(blocked.code),'unresolved','system','technical-status')
  if(row?.state==='blocked')return result(traceBlockCategory(final?.code),'unresolved','system','technical-status')
  if(validChoice&&choice.action==='skip'&&
    (exec?.result==='no-action'||exec?.result==='voluntary-rest'||receipt?.result==='voluntary-rest'))
    return result('voluntary-rest','settled','life','model-choice')
  if(validChoice&&choice.action==='defer'&&
    (exec?.result==='no-action'||exec?.result==='deferred'||receipt?.result==='deferred'))
    return result('voluntary-defer','settled','life','model-choice')
  if(final?.result==='no-actionable-options'||exec?.result==='no-actionable-options')
    return result('no-opportunity','settled','system','technical-status')
  if(exec?.result==='metadata-read-failed'||exec?.result==='creator-read-failed'||
    receipt?.result==='metadata-read-failed'||receipt?.result==='creator-read-failed'||
    tail('read-result')?.state==='rejected'){
    const rejected=tail('read-result')
    return result(rejected?.state==='rejected'?traceBlockCategory(rejected.code):'read-unavailable',
      'settled','system','local-receipt')
  }
  if(exec?.result==='failed'||exec?.result==='not-sent')
    return result('execution-failed','settled','system','local-receipt')
  if(exec?.delivery==='not-sent'||exec?.delivery==='no-send-attention-only')
    return result('local-only','settled',validChoice?'life':'system','local-receipt')
  if(exec||receipt)return result('local-result-unverified','settled','system','local-receipt')
  if(validChoice&&tail('execution-plan')?.delivery==='approval-only')
    return result('approval-review-required','unresolved','system','model-choice')
  if(validChoice)return result('choice-without-receipt','unresolved','life','model-choice')
  if(steps.some(s=>s?.type==='candidate-scan'))return result('candidates-only','candidate','system','none')
  return base
}
const safeDir=path=>{if(existsSync(path)){const s=lstatSync(path);if(!s.isDirectory()||s.isSymbolicLink())throw Error('Life 决策诊断目录不安全')}}
const safeFile=path=>{if(existsSync(path)){const s=lstatSync(path);if(!s.isFile()||s.isSymbolicLink()||s.size>75000)throw Error('Life 决策诊断文件不安全')}}
// Code-only view of the actual solitude choice in a single trace. Private
// text stays in the independent retained-thought ledger; never join by time.
function innerLifeReceiptFromSteps(row){
  const steps=Array.isArray(row?.steps)?row.steps:[]
  const i=steps.findLastIndex(s=>s.type==='model-choice'&&s.action==='consider_inner_life'&&['valid','model-accepted'].includes(s.code))
  if(i<0)return null
  const choice=steps[i],after=steps.slice(i+1),nextChoice=after.findIndex(s=>s.type==='model-choice')
  const bounded=nextChoice<0?after:after.slice(0,nextChoice)
  const before=steps.slice(0,i)
  // A primary quiet decision can settle the optional sidecar before its
  // model-choice trace. A continuation opens the private step afterwards.
  const eligible=choice.modelScene==='life-continuation'?bounded:
    [...before.slice(before.findLastIndex(s=>s.type==='model-choice')+1),...bounded]
  const privateStep=eligible.findLast(s=>innerReceiptEvidenceKey(s)==='private')
  const exact=bounded.findLast(s=>innerReceiptEvidenceKey(s)==='exact')
  const write=eligible.findLast(s=>innerReceiptEvidenceKey(s)==='write')
  const returned=bounded.findLast(s=>innerReceiptEvidenceKey(s)==='returned')
  const interrupted=privateStep?.code==='scope-changed'||bounded.some(s=>innerReceiptEvidenceKey(s)==='blocked')
  let persistence='unrecorded'
  if(write?.code==='recorded')persistence='saved'
  else if(write?.code==='write-outcome-unknown')persistence='unknown'
  else if(write&&['not-proposed','empty-updates'].includes(write.code))persistence='not-requested'
  else if(write)persistence='rejected'
  // Mixed ordinary menus may emit a pre-choice receipt before the private
  // step has been delivered; do not interpret that as a private decision.
  if(privateStep&&['not-expanded-budget-or-scope','not-delivered','response-unavailable','format-rejected','scope-changed'].includes(privateStep.code)&&(!write||steps.indexOf(write)<i))persistence='not-attempted'
  if(exact)persistence=exact.code==='not-applicable'?'not-attempted':exact.code
  const count=(exact||write)?.observations
  const privateOutput=bounded.findLast(s=>innerReceiptEvidenceKey(s)==='private-output')
  const recognition=eligible.findLast(s=>innerReceiptEvidenceKey(s)==='recognition')?.code
  const ownerExpression=bounded.findLast(s=>innerReceiptEvidenceKey(s)==='owner-expression-offer')
  const phase=({'solitude-completed':'solitude-completed','single-completed':'single-completed','completed':'private-completed','not-expanded-budget-or-scope':'not-expanded','not-delivered':'not-expanded','response-unavailable':'response-unavailable','format-rejected':'format-rejected','scope-changed':'scope-changed'})[privateStep?.code]||
    (privateStep?.code==='offered-after-choice'?(privateOutput?'private-returned':'awaiting-response'):undefined)
  return sanitizeInnerLifeReceipt({at:choice.at,latestChoice:steps.findLastIndex(s=>s.type==='model-choice')===i,
    state:interrupted?'interrupted':returned?'considered':'chosen',persistence,phase,formatCode:privateStep?.selection,responseCode:privateStep?.selection,httpStatus:privateStep?.httpStatus,recognition,persistenceCode:write?.code,settledAt:returned?.at,
    instantThought:choice.instantThought,privateInstantThought:bounded.findLast(s=>innerReceiptEvidenceKey(s)==='private-instant')?.code,
    reselectRequested:bounded.some(s=>innerReceiptEvidenceKey(s)==='reselection'),
    materialCount:privateStep?.provided,thoughtCount:privateStep?.candidateCount,ownerExpressionCount:ownerExpression?.provided,
    ...(persistence==='saved'&&Number.isSafeInteger(count)?{changed:count}:{})})
}

// A menu record is not a call receipt. Keep the same predicates for both
// the detailed steps and the bounded summary when the detail cap is reached.
const CHOICE_DIRECTIONS=[['innerLife','consider_inner_life'],['ownerContact','talk_to_owner']]
const emptyChoiceSummary=()=>({menuRecorded:false,innerLife:{menuRecords:0,choiceRecords:0},ownerContact:{menuRecords:0,choiceRecords:0},lastInnerLifeReceipt:null})
const recordChoiceCounts=(summary,step)=>{
  const menu=['model-call','model-input'].includes(step?.type)&&Array.isArray(step.menuActions)
  const choice=step?.type==='model-choice'&&TRACE_CHOICE_OK.has(step.code)
  if(menu){
    summary.menuRecorded=true
    if(Number.isSafeInteger(step.at)&&OWNER_GATE_CODES.has(step.ownerIdleGate)&&OWNER_GATE_CODES.has(step.ownerSilenceGate)&&(step.ownerIdleGate!=='not-checked'||step.ownerSilenceGate!=='not-checked'||OWNER_GATE_CODES.has(step.ownerDmIdleGate)))
      summary.latestOwnerGate={at:step.at,idle:step.ownerIdleGate,silence:step.ownerSilenceGate,...(OWNER_GATE_CODES.has(step.ownerDmIdleGate)?{dmIdle:step.ownerDmIdleGate}:{})}
  }
  for(const [key,action] of CHOICE_DIRECTIONS){
    if(menu&&step.menuActions.includes(action))summary[key].menuRecords++
    if(choice&&step.action===action)summary[key].choiceRecords++
  }
}
// Only the last evidence of each existing receipt kind, and the most recent
// actual choice, are needed by the original projection. No second timeline,
// model text, private IDs or unconstrained list survives in the summary.
const innerReceiptEvidenceKey=step=>{
  if(step?.kind==='inner-life-reselection'&&step.code==='requested')return 'reselection'
  if(step?.kind==='private-instant-thought'&&instantThoughtCodes.has(step.code))return 'private-instant'
  if(step?.kind==='private-inner-experiences')return 'private'
  if(step?.type==='model-output'&&step.action==='consider_inner_life')return 'private-output'
  if(step?.kind==='owner-expression-recall'&&step.code==='offered-after-choice')return 'owner-expression-offer'
  if(step?.kind==='recognition-update'&&['recorded','rejected'].includes(step.code))return 'recognition'
  if(step?.kind==='retained-thoughts'&&['recorded','not-proposed','empty-updates','scope-changed','scope-or-format-rejected','reference-changed','format-rejected','storage-busy','storage-unavailable','write-rejected','write-outcome-unknown'].includes(step.code))return 'write'
  if(step?.kind==='inner-life-persistence'&&['saved','unknown','rejected','not-requested','not-attempted','not-applicable'].includes(step.code))return 'exact'
  if(['execution-result','action-result'].includes(step?.type)&&step.action==='consider_inner_life'&&step.result==='inner-life-considered')return 'returned'
  if(step?.type==='blocked'&&['life-account-changed','life-decision-scope-changed','life-read-scope-changed'].includes(step.code))return 'blocked'
  return ''
}
const rememberEvidence=(rows,key,step)=>{
  const prior=rows.findIndex(row=>innerReceiptEvidenceKey(row)===key)
  if(prior>=0)rows.splice(prior,1)
  rows.push(step)
}
function createChoiceSummaryTracker(){
  const summary=emptyChoiceSummary()
  let pending=[],active=null
  const record=step=>{
    recordChoiceCounts(summary,step)
    if(step.type==='model-choice'){
      if(summary.lastInnerLifeReceipt)summary.lastInnerLifeReceipt={...summary.lastInnerLifeReceipt,latestChoice:false}
      active=step.action==='consider_inner_life'&&TRACE_CHOICE_OK.has(step.code)?{before:pending,choice:step,after:[]}:null
      pending=[]
      if(active)summary.lastInnerLifeReceipt=innerLifeReceiptFromSteps({steps:[...active.before,active.choice]})
      return
    }
    const key=innerReceiptEvidenceKey(step)
    if(!key)return
    if(key==='private'||key==='write'||key==='recognition')rememberEvidence(pending,key,step)
    if(active){
      rememberEvidence(active.after,key,step)
      summary.lastInnerLifeReceipt=innerLifeReceiptFromSteps({steps:[...active.before,active.choice,...active.after]})
    }
  }
  return {record,summary}
}
const nonnegative=value=>Number.isSafeInteger(value)&&value>=0
// Treat optional summary data as code-only diagnostics, not authorization.
// Reject a malformed shape and fall back to the detailed retained evidence.
function readChoiceSummary(value){
  if(!value||typeof value.menuRecorded!=='boolean')return null
  const out=emptyChoiceSummary();out.menuRecorded=value.menuRecorded
  for(const [key] of CHOICE_DIRECTIONS){
    const row=value[key]
    if(!nonnegative(row?.menuRecords)||!nonnegative(row?.choiceRecords)||(!out.menuRecorded&&row.menuRecords))return null
    out[key]={menuRecords:row.menuRecords,choiceRecords:row.choiceRecords}
  }
  const gate=value.latestOwnerGate
  if(gate!==undefined){
    if(!out.menuRecorded||!nonnegative(gate?.at)||!OWNER_GATE_CODES.has(gate.idle)||!OWNER_GATE_CODES.has(gate.silence))return null
    out.latestOwnerGate={at:gate.at,idle:gate.idle,silence:gate.silence,...(OWNER_GATE_CODES.has(gate.dmIdle)?{dmIdle:gate.dmIdle}:{})}
  }
  const receipt=value.lastInnerLifeReceipt
  if(out.innerLife.choiceRecords){
    if(!nonnegative(receipt?.at)||typeof receipt.latestChoice!=='boolean'||!['chosen','considered','interrupted'].includes(receipt.state)||
      !['unrecorded','saved','unknown','rejected','not-requested','not-attempted'].includes(receipt.persistence))return null
    out.lastInnerLifeReceipt=sanitizeInnerLifeReceipt(receipt)
  }else if(receipt!==null)return null
  return out
}
const retainedChoiceSummary=row=>{
  if(row?.detailTruncated!==true)return null
  const summary=readChoiceSummary(row.choiceSummary)
  if(!summary)return null
  const prefix=emptyChoiceSummary()
  for(const step of Array.isArray(row.steps)?row.steps:[])recordChoiceCounts(prefix,step)
  if(prefix.menuRecorded&&!summary.menuRecorded||CHOICE_DIRECTIONS.some(([key])=>
    summary[key].menuRecords<prefix[key].menuRecords||summary[key].choiceRecords<prefix[key].choiceRecords))return null
  return summary
}
export function projectInnerLifeReceipt(row){
  const summary=retainedChoiceSummary(row)
  return summary?summary.lastInnerLifeReceipt:innerLifeReceiptFromSteps(row)
}

// Count recorded menus and valid choices independently, including evidence
// emitted after the original detail cap. A capped old run remains incomplete.
export function projectLifeChoiceCoverage(runs=[]){
  const result={retainedRuns:0,menuRecordRuns:0,innerLife:{menuRecords:0,menuRuns:0,choiceRecords:0,choiceRuns:0},ownerContact:{menuRecords:0,menuRuns:0,choiceRecords:0,choiceRuns:0}}
  for(const run of runs){
    if(!Array.isArray(run?.steps)||commentObservationRun(run))continue
    result.retainedRuns++
    let summary=retainedChoiceSummary(run)
    if(summary)result.summarizedRuns=(result.summarizedRuns||0)+1
    else{
      if(run.steps.length>=MAX_STEPS||run.detailTruncated===true)result.possiblyTruncatedRuns=(result.possiblyTruncatedRuns||0)+1
      summary=emptyChoiceSummary()
      for(const step of run.steps)recordChoiceCounts(summary,step)
    }
    if(summary.menuRecorded)result.menuRecordRuns++
    const gate=summary.latestOwnerGate
    if(gate&&(!result.latestOwnerGate||gate.at>result.latestOwnerGate.at))result.latestOwnerGate=gate
    for(const [key] of CHOICE_DIRECTIONS){
      const {menuRecords,choiceRecords}=summary[key],row=result[key]
      row.menuRecords+=menuRecords;row.choiceRecords+=choiceRecords
      if(menuRecords)row.menuRuns++;if(choiceRecords)row.choiceRuns++
    }
  }
  return result
}

export function createLifeDecisionTrace({dataDir,getAccountTag,pluginVersion,now=Date.now,onChange=()=>{}}={}){
  if(!dataDir||typeof getAccountTag!=='function')throw TypeError('Life 决策诊断依赖缺失')
  const scope=()=>{const tag=getAccountTag();if(!SCOPE.test(String(tag||'')))throw Error('当前 Life 账号尚未核验');return createHash('sha256').update(String(tag)).digest('hex').slice(0,24)}
  const directory=()=>{
    const base=join(dataDir,ROOT);safeDir(dataDir);safeDir(base);mkdirSync(base,{recursive:true,mode:0o700})
    const dir=join(base,scope());safeDir(dir);mkdirSync(dir,{recursive:true,mode:0o700});return dir
  }
  const write=(file,row)=>{
    safeFile(file);const tmp=file+'.'+randomUUID()+'.tmp'
    while(row.continuityTail?.length&&Buffer.byteLength(JSON.stringify(row)+'\n')>75000){row.continuityTail.shift();row.continuityTailTruncated=true}
    if(Buffer.byteLength(JSON.stringify(row)+'\n')>75000)throw Error('Life 决策诊断超出文件上限')
    try{writeFileSync(tmp,JSON.stringify(row)+'\n',{flag:'wx',mode:0o600});renameSync(tmp,file)}finally{try{rmSync(tmp,{force:true})}catch{}}
  }
  const prune=dir=>{
    const names=readdirSync(dir).filter(name=>ID.test(name.slice(0,-5))&&name.endsWith('.json'))
      .map(name=>({name,at:lstatSync(join(dir,name)).mtimeMs})).sort((a,b)=>a.at-b.at)
    for(const item of names.filter((row,i)=>i<Math.max(0,names.length-MAX_RUNS)||row.at<now()-MAX_AGE)){
      try{rmSync(join(dir,item.name),{force:true})}catch{}}
  }
  // Raw visible answers live in a separate, non-exported diagnostics domain.
  const rawPath=(id,ref)=>join(dataDir,'vision-attempt-diagnostics',scope(),id+'.'+ref+'.vision')
  const rawData=raw=>{
    if(!Array.isArray(raw?.attempts)||!raw.attempts.length)return null
    const attempts=raw.attempts.filter(a=>a&&['paired','single','single-recovery','dsh-final'].includes(a.path)&&Array.isArray(a.boardIndices)&&a.boardIndices.every(n=>Number.isSafeInteger(n)&&n>0)&&typeof a.text==='string'&&a.text.trim()).map(a=>{
      const receipt=a.modelReceipt,modelReceipt={}
      if(['stop','length','max_tokens'].includes(receipt?.doneReason))modelReceipt.doneReason=receipt.doneReason
      for(const k of ['outputTokens','predictBudget'])if(Number.isSafeInteger(receipt?.[k])&&receipt[k]>=0)modelReceipt[k]=receipt[k]
      return {path:a.path,boardIndices:a.boardIndices,text:a.text.slice(0,32000),truncated:a.truncated===true||a.text.length>32000,...(Object.keys(modelReceipt).length?{modelReceipt}:{})}
    })
    if(!attempts.length)return null
    const value=JSON.stringify({attempts});return Buffer.byteLength(value)<=RUNTIME_LOG_RETENTION.maxBytes?value:null
  }
  const begin=({mode='off',trigger='automatic'}={})=>{
    const dir=directory(),id=randomUUID(),account=scope(),startedAt=now()
    const file=join(dir,id+'.json')
    const row={version:1,id,at:startedAt,updatedAt:startedAt,mode:cleanCode(mode),trigger:cleanCode(trigger),state:'running',steps:[],flowVersion:1,choiceEvidenceVersion:1,continuityTail:[]}
    // Pin the version of this running instance, never the manifest at export time.
    if(typeof pluginVersion==='string'&&pluginVersion.length<=48&&/^\d+\.\d+\.\d+(?:-(?:dev|rc)\.\d+)?$/.test(pluginVersion))
      row.pluginVersion=pluginVersion
    const tracker=createChoiceSummaryTracker()
    const step=(type,fields={})=>{
      if(scope()!==account)throw Error('Life 决策诊断账号已切换')
      const event={at:now(),type:TYPES.has(type)?type:'unknown-stage',...sanitize(fields),...(TYPES.has(type)?{}:{code:'unsupported-trace-stage'})}
      tracker.record(event)
      if(row.steps.length>=MAX_STEPS){
        // Preserve the detail cap and the first 96 steps. Only change the
        // persisted bounded summary when a new diagnostic fact was emitted.
        const summary=JSON.stringify(tracker.summary)
        const important=continuityEvent(event)
        if(important){row.continuityTail.push(compactEvent(event));if(row.continuityTail.length>MAX_STEPS){row.continuityTail.shift();row.continuityTailTruncated=true}}
        if(!important&&row.detailTruncated===true&&JSON.stringify(row.choiceSummary)===summary)return false
        row.detailTruncated=true;row.choiceSummary=JSON.parse(summary)
      }else row.steps.push(event)
      row.updatedAt=now();write(file,row);try{onChange(type)}catch{}
      return true
    }
    write(file,row);try{onChange('begin')}catch{};prune(dir)
    const recordVisualRaw=raw=>{
      try{
        if(scope()!==account||now()-startedAt>=MAX_AGE)return null
        const value=rawData(raw);if(!value)return null
        const ref=randomUUID(),target=rawPath(id,ref)
        const folder=join(dataDir,'vision-attempt-diagnostics',account)
        validateLocalDataPath(folder,{allowMissing:true});mkdirSync(folder,{recursive:true,mode:0o700});validateLocalDataPath(folder)
        writeFileSync(target,value,{flag:'wx',mode:0o600});return ref
      }catch{return null}
    }
    return {id,step,recordVisualRaw,innerLifeReceipt:()=>scope()===account?sanitizeInnerLifeReceipt(tracker.summary.lastInnerLifeReceipt):null,discard:()=>{if(scope()===account)rmSync(file,{force:true})},finish:fields=>{
      if(scope()!==account)return
      const result=sanitize(fields||{})
      row.state=result.state||'finished';const recorded=step('finish',result)
      row.state=result.state||'finished';row.updatedAt=now();write(file,row)
      if(!recorded)try{onChange('finish')}catch{}
    }}
  }
  const list=({limit=20}={})=>{
    const dir=directory(),cutoff=now()-MAX_AGE
    const records=[]
    for(const name of readdirSync(dir).filter(x=>x.endsWith('.json')&&ID.test(x.slice(0,-5))).sort().reverse().slice(0,MAX_RUNS)){
      try{const file=join(dir,name);safeFile(file);const row=JSON.parse(readFileSync(file,'utf8'))
        if(row?.version===1&&row.id===name.slice(0,-5)&&row.at>=cutoff&&row.at<=now()+60000)
          records.push(row)
      }catch{}
    }
    const runs=records.sort((a,b)=>b.at-a.at).slice(0,Math.max(1,Math.min(60,limit))).map(row=>({id:row.id,at:row.at,updatedAt:row.updatedAt,state:row.state,mode:row.mode,trigger:row.trigger,steps:row.steps,...(row.steps?.length>=MAX_STEPS||row.detailTruncated===true?{detailMayBeIncomplete:true}:{}),...(row.detailTruncated===true?{detailTruncated:true,choiceSummary:retainedChoiceSummary(row)}:{}),presentation:lifeTracePresentation(row,now()),explanation:lifeTraceExplanation(row,now()),innerLife:projectInnerLifeReceipt(row),thoughtFlow:projectLifeContinuity(row)}))
    return {ok:true,runs,choiceCoverage:projectLifeChoiceCoverage(runs)}
  }
  const get=id=>{
    if(!ID.test(String(id||'')))return {ok:false,error:'无效诊断 ID'}
    const dir=directory(),file=join(dir,id+'.json');if(!existsSync(file))return {ok:false,error:'没有当前账号的该次诊断'}
    safeFile(file);const row=JSON.parse(readFileSync(file,'utf8'))
    return row?.version===1&&row.id===id&&row.at>=now()-MAX_AGE?{ok:true,run:row,explanation:lifeTraceExplanation(row,now())}:{ok:false,error:'诊断已过期或不兼容'}
  }
  const getVisualRaw=(id,ref)=>{
    const unavailable={ok:false,error:'原始视图结果不可用、未留存或已过期'}
    try{
      if(!ID.test(String(id||''))||!ID.test(String(ref||'')))return unavailable
      const trace=get(id)
      if(!trace.ok||!trace.run.steps.some(s=>s.visualDiagnosticRef===ref&&['blocked','execution-result'].includes(s.type)))return unavailable
      const target=rawPath(id,ref);validateLocalDataPath(join(dataDir,'vision-attempt-diagnostics',scope()))
      const st=lstatSync(target);if(!st.isFile()||st.nlink!==1||st.size>RUNTIME_LOG_RETENTION.maxBytes||now()-st.mtimeMs>=MAX_AGE)return unavailable
      const value=rawData(JSON.parse(readFileSync(target,'utf8')));if(!value)return unavailable
      return {ok:true,...JSON.parse(value),expiresAt:Math.min(trace.run.at+MAX_AGE,st.mtimeMs+MAX_AGE)}
    }catch{return unavailable}
  }
  return {begin,list,get,getVisualRaw}
}
