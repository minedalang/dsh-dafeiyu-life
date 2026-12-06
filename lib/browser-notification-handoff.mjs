import {createNotificationLifecycle} from './notification-receive-lifecycle.mjs'

// Host-side handoff for one verified managed receiver, never a remote endpoint
// or a second scheduler. The caller must bind the receiver's expected UID to
// the same account scope and authorize its traffic before starting it.
// No automatic production installation, credential import, or browser launch.
export function createBrowserNotificationHandoff({accountTag,generation,fallbackOnTechnicalError=false}){
  const life=createNotificationLifecycle({accountTag,generation})
  let lease=null,documentGeneration=null,revisions={},changes={},refreshRevision=0,closed=false,terminal=false
  const emptyState=()=>({identity:'unverified',connection:'not-observed',stopReason:null,reloginRequired:false,verifiedAt:null,lastReceivedAt:null,dmBaseline:false,socialBaseline:false,officialObserverAttached:false,officialUnreadRevision:0})
  let browserState=emptyState()
  const timestamp=value=>Number.isSafeInteger(value)&&value>=0?value:null
  const disconnect=()=>{if(lease)life.disconnect(lease);lease=null;revisions={};changes={};refreshRevision=0}
  function observe(state){
    if(closed||terminal)return false
    browserState={identity:state.identity,connection:state.connection,stopReason:state.stopReason||null,reloginRequired:state.reloginRequired===true,
      verifiedAt:state.identity==='verified'?timestamp(state.verifiedAt):null,lastReceivedAt:timestamp(state.lastReceivedAt),
      officialObserverAttached:state.identity==='verified'&&state.officialObserverAttached===true,officialUnreadRevision:timestamp(state.officialUnreadRevision)??0,
      dmBaseline:state.identity==='verified'&&Boolean(state.snapshot?.dm),socialBaseline:state.identity==='verified'&&Boolean(state.snapshot?.social)}
    if(state.stopReason){
      disconnect();terminal=true
      // Only browser-local failures may return to independently bound HTTP.
      // Explicit/ambiguous platform refusal and identity mismatch stay blocked.
      const fallback=fallbackOnTechnicalError&&['login-required','identity-response-invalid','identity-response-unavailable','page-left-official-origin'].includes(state.stopReason)
      if(!fallback){if(state.reloginRequired)life.expire();else if(state.stopReason!=='closed')life.deny()}
      return false
    }
    if(documentGeneration!==state.generation){disconnect();documentGeneration=state.generation}
    if(state.identity!=='verified'||state.connection!=='receiving'||!state.snapshot?.dm||!state.snapshot?.social){disconnect();return false}
    if(!lease){lease=life.begin();life.ready(lease,{requestCatchUp:true})}
    // A new DM response must not make the previous social response fresh
    // (or vice versa). The managed receiver supplies independent revisions.
    const next=state.counterRevisions??{dm:state.counterRevision,social:state.counterRevision}
    const updated={}
    for(const lane of ['dm','social'])if(next[lane]!==revisions[lane])updated[lane]=state.snapshot[lane]
    if(Object.keys(updated).length&&!life.accept(lease,updated))return false
    revisions={...next}
    // A generic unread instruction is not an unread count or category. Only
    // same-connection counters whose request started after the instruction
    // can satisfy its corresponding refresh obligation. First/reconnect
    // catch-up remains separate under the existing scheduler rules.
    if(Number.isSafeInteger(state.refreshRevision)&&state.refreshRevision>refreshRevision){
      if(!life.requestRefresh(lease,state.refreshRevision))return false
      refreshRevision=state.refreshRevision
    }
    for(const lane of ['dm','social'])if(updated[lane]&&Number.isSafeInteger(state.counterRefreshRevisions?.[lane]))life.completeRefresh(lease,lane,state.counterRefreshRevisions[lane])
    // A real increase can be followed by a decrease before the next tick.
    // Retain the existing category hint as well as the latest count so that
    // coalescing does not erase verified discovery work.
    for(const category of ['dm','replies','mentions']){
      const observed=state.changeRevisions?.[category]
      if(Number.isSafeInteger(observed)&&observed>(changes[category]??0)){
        if(!life.acceptHint(lease,category))return false
        changes[category]=observed
      }
    }
    return true
  }
  return {observe,source:scope=>life.source(scope),status:()=>({...browserState,transport:life.status()}),
    close(){if(closed)return;closed=true;browserState={...emptyState(),stopReason:browserState.stopReason||'closed',reloginRequired:browserState.reloginRequired};life.close()}}
}
