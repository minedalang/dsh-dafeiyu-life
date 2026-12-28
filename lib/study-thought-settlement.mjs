import {createHash} from 'node:crypto'

export function studyThoughtAuthority({refreshCfg,isLocalLifeScope,platformSkillLearningScope,
  platformPracticeActive,trustedLifeAccountTag,accountBinding,automaticSession,getSessionIntegration,sessionId}){
  return tag=>{
    refreshCfg()
    const local=isLocalLifeScope(tag),scope=local?tag:platformSkillLearningScope()
    if(!scope||!local&&(!platformPracticeActive()||tag!==trustedLifeAccountTag()||
      accountBinding.status().blocked||!automaticSession.current()))return null
    // Offline Life has a trusted local policy while platform dispatch is disabled.
    const {mode,revision}=local?getSessionIntegration():automaticSession.capture()
    if(mode!==(local?'memory-foundation':'autonomous-life')||!Number.isSafeInteger(revision)||revision<0)return null
    return {scope,identity:[mode,revision,accountBinding.generation(),sessionId()]}
  }
}

// One voluntary private delta per scope. The existing planner run lease
// excludes other turns. The workbench lock always precedes the thought lock.
// Neither this adapter nor the pending delta can dispatch a tool or model.
export function createStudyThoughtSettlement({opportunities,workbench,resolve}){
  function capture(accountTag){
    const source=resolve(accountTag)
    if(!source?.scope||!source.identity)return null
    const stamp=source=>createHash('sha256').update(JSON.stringify([
      'study-thought-v1',accountTag,source.scope,source.identity
    ])).digest('hex')
    const authority=stamp(source)
    return {scope:source.scope,authority,current:()=>{
      const live=resolve(accountTag)
      return !!live&&authority===stamp(live)
    }}
  }
  function prepare({accountTag,offered,updates,isCurrent},receipt){
    const binding=capture(accountTag)
    if(!binding||binding.scope!==receipt.scope)return
    const result=opportunities.prepareStudyThought({accountTag,offered,updates,
      isCurrent:()=>binding.current()&&isCurrent()},{receipt,authority:binding.authority})
    return result?.link
  }
  function cancel(accountTag,link){
    return opportunities.cancelStudyThought(accountTag,link)
  }
  function recover(accountTag){
    const link=opportunities.pendingStudyLink(accountTag)
    if(!link)return 'absent'
    const binding=capture(accountTag)
    if(!binding)return 'unavailable'
    const {scope,authority,current}=binding
    const result=workbench.reconcileStudyThought(scope,current,verify=>
      opportunities.recoverStudyThought({accountTag,isCurrent:current},{authority,verify}))
    if(result?.ok)return result.changed?'recovered':'absent'
    // Never overwrite a different operation. A changed dependency retires
    // only the obsolete proposal, never an existing thought or study record.
    if(result?.error==='stale'&&current()&&cancel(accountTag,link)?.ok)return 'invalidated'
    return 'unavailable'
  }
  return {prepare,cancel,recover}
}
