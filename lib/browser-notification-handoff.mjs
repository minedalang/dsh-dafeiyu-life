import {createNotificationLifecycle} from './notification-receive-lifecycle.mjs'

// Same live evidence used for connection handoff and confirmed recovery.
export function hasCurrentReceiveProof(state){
  return Boolean(state&&!state.stopReason&&state.identity==='verified'&&state.connection==='receiving'&&state.officialObserverAttached===true&&Number.isSafeInteger(state.verifiedAt)&&state.verifiedAt>0&&Number.isSafeInteger(state.lastReceivedAt)&&state.lastReceivedAt>=state.verifiedAt&&Number.isSafeInteger(state.receivedFrames)&&state.receivedFrames>0)
}

// Host-side handoff for one verified managed receiver, never a remote endpoint
// or a second scheduler. The caller must bind the receiver's expected UID to
// the same account scope and authorize its traffic before starting it.
// No automatic production installation, credential import, or browser launch.
export function createBrowserNotificationHandoff({accountTag,generation,fallbackOnTechnicalError=false,independentLanes=false}){
  const life=createNotificationLifecycle({accountTag,generation})
  let lease=null,documentGeneration=null,revisions={},changes={},refreshRevision=0,closed=false,terminal=false,lanes={dm:false,social:false},laneCatchUp=null,laneKeys={}
  // A current verified frame and attached official observer permit a fresh, committed HTTP baseline even in a quiet connection. A real business hint remains a separate proof; neither is a new message.
  // It is not a browser counter or a new message, and is never persisted as transport proof.
  let dmProofKey=null,dmHintSeen=0,unreadHintSeen=0,dmHintProven=false,dmHttpBaseline=null,socialHintProven=false,socialHttpBaseline=null,connectionProven=false
  const clearDmProof=()=>{dmProofKey=null;dmHintProven=false;dmHttpBaseline=null;socialHintProven=false;socialHttpBaseline=null;connectionProven=false}
  const emptyState=()=>({identity:'unverified',connection:'not-observed',stopReason:null,reloginRequired:false,verifiedAt:null,lastReceivedAt:null,dmBaseline:false,socialBaseline:false,officialObserverAttached:false,officialUnreadRevision:0})
  let browserState=emptyState()
  const timestamp=value=>Number.isSafeInteger(value)&&value>=0?value:null
  const disconnect=()=>{if(lease)life.disconnect(lease);lease=null;revisions={};changes={};refreshRevision=0;lanes={dm:false,social:false};laneCatchUp=null;laneKeys={};clearDmProof();dmHintSeen=0;unreadHintSeen=0}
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
      const fallback=fallbackOnTechnicalError&&['login-required','identity-response-invalid','identity-response-unavailable','page-left-official-origin','browser-resource-control-failed','browser-read-admission-failed'].includes(state.stopReason)
      if(!fallback){if(state.reloginRequired)life.expire();else if(state.stopReason!=='closed')life.deny()}
      return false
    }
    if(documentGeneration!==state.generation){disconnect();documentGeneration=state.generation}
    if(state.identity!=='verified'||state.connection!=='receiving'){disconnect();return false}
    // A verified live observer can hand off genuine hints and independent
    // counters even before both baselines. Keep HTTP fallback until both exist.
    if(!lease)lease=life.begin()
    const hintRevision=timestamp(state.officialDmRevision)??0
    const unreadRevision=browserState.officialUnreadRevision
    if(independentLanes){
      if(!browserState.officialObserverAttached){clearDmProof();dmHintSeen=hintRevision;unreadHintSeen=unreadRevision}
      else{
        if(!dmProofKey)dmProofKey=Object.freeze({})
        connectionProven=hasCurrentReceiveProof(state)
        // The same official listener handles DM and generic unread instructions.
        // Generic unread proves live delivery, not a DM event or count.
        if(hintRevision>dmHintSeen||unreadRevision>unreadHintSeen)dmHintProven=true
        if(unreadRevision>unreadHintSeen)socialHintProven=true
        dmHintSeen=hintRevision;unreadHintSeen=unreadRevision
      }
    }
    const browserReady=Boolean(state.snapshot?.dm&&state.snapshot?.social)
    const ready=browserReady||Boolean(independentLanes&&browserState.officialObserverAttached&&(browserState.dmBaseline||dmHttpBaseline)&&(browserState.socialBaseline||socialHttpBaseline))
    if(ready)life.ready(lease,{requestCatchUp:!independentLanes})
    if(independentLanes){
      const nextLanes={dm:Boolean(ready||browserState.officialObserverAttached&&(browserState.dmBaseline||dmHttpBaseline)),social:Boolean(ready||browserState.officialObserverAttached&&(browserState.socialBaseline||socialHttpBaseline))}
      for(const lane of ['dm','social']){
        if(nextLanes[lane]&&!lanes[lane]){laneCatchUp={...laneCatchUp,[lane]:true};laneKeys[lane]=Object.freeze({})}
        if(!nextLanes[lane])delete laneKeys[lane]
      }
      lanes=nextLanes
    }
    // A new DM response must not make the previous social response fresh
    // (or vice versa). The managed receiver supplies independent revisions.
    const next=state.counterRevisions??{dm:state.counterRevision,social:state.counterRevision}
    const updated={}
    for(const lane of ['dm','social'])if(state.snapshot?.[lane]&&next[lane]!==revisions[lane])updated[lane]=state.snapshot[lane]
    if(Object.keys(updated).length&&!life.accept(lease,updated,{verifiedObservation:true}))return false
    for(const lane of Object.keys(updated))revisions[lane]=next[lane]
    // A generic unread instruction is not an unread count or category. Only
    // same-connection counters whose request started after the instruction
    // can satisfy its corresponding refresh obligation. First/reconnect
    // catch-up remains separate under the existing scheduler rules.
    if((ready||independentLanes&&browserState.officialObserverAttached)&&Number.isSafeInteger(state.refreshRevision)&&state.refreshRevision>refreshRevision){
      if(!life.requestRefresh(lease,state.refreshRevision,{verifiedObservation:independentLanes}))return false
      refreshRevision=state.refreshRevision
    }
    for(const lane of ['dm','social'])if(updated[lane]&&Number.isSafeInteger(state.counterRefreshRevisions?.[lane]))life.completeRefresh(lease,lane,state.counterRefreshRevisions[lane])
    // A real increase can be followed by a decrease before the next tick.
    // Retain the existing category hint as well as the latest count so that
    // coalescing does not erase verified discovery work.
    for(const category of ['dm','replies','mentions']){
      const observed=state.changeRevisions?.[category]
      if(Number.isSafeInteger(observed)&&observed>(changes[category]??0)){
        if(!life.acceptHint(lease,category,{verifiedObservation:true}))return false
        changes[category]=observed
      }
    }
    return true
  }
  function source(scope){
    const obligations=laneCatchUp
    // An observer can reattach after its original counter snapshot was
    // acknowledged. The lane-only catch-up still needs a lease-bound receipt.
    const receipt=life.source(scope,{independentCatchUp:Boolean(independentLanes&&obligations)});if(!receipt||!independentLanes)return receipt
    // Internal opaque lane identity survives acknowledgement, but never reattachment.
    const lane=(name)=>({...receipt[name],mode:receipt[name].mode==='blocked'?'blocked':lanes[name]?'push':'http',...(laneKeys[name]?{catchUpKey:laneKeys[name]}:{})})
    const proof=dmProofKey,token=lease
    // Expose only to the owning scheduler. Called after its successful, fresh
    // HTTP read has been durably recorded, not on startup or cached data.
    const hasProof=name=>connectionProven||(name==='dm'?dmHintProven:socialHintProven)
    const canConfirm=name=>Boolean(proof&&hasProof(name)&&!lanes[name]&&receipt[name].mode!=='blocked')
    const confirm=name=>{
      const eligible=canConfirm(name)
      return ()=>{
        if(!eligible||closed||terminal||!token||lease!==token||dmProofKey!==proof||!hasProof(name)||!browserState.officialObserverAttached||lanes[name])return false
        const evidence=(name==='dm'?dmHintProven:socialHintProven)?'http-assisted':'http-verified-connection'
        if(name==='dm')dmHttpBaseline=evidence;else socialHttpBaseline=evidence
        lanes[name]=true;laneKeys[name]=Object.freeze({})
        // This lane's HTTP counter is already committed; no extra catch-up.
        if(lanes.dm&&lanes.social)life.ready(lease)
        return true
      }
    }
    return {...receipt,dm:lane('dm'),social:lane('social'),...(canConfirm('dm')?{confirmDmHttpBaseline:confirm('dm')}:{}),...(canConfirm('social')?{confirmSocialHttpBaseline:confirm('social')}:{}),...(obligations?{catchUp:true,catchUpLanes:{...obligations}}:{}),acknowledge(){
      if(laneCatchUp!==obligations)return false
      const accepted=receipt.acknowledge();if(accepted)laneCatchUp=null;return accepted
    }}
  }
  const status=()=>{
    const transport=life.status()
    const dmBaselineSource=browserState.dmBaseline?'browser':dmHttpBaseline
    const socialBaselineSource=browserState.socialBaseline?'browser':socialHttpBaseline
    return {...browserState,socialBaselineSource,socialBaselineWait:socialBaselineSource?null:!browserState.officialObserverAttached?'waiting-observer':(socialHintProven||connectionProven)?'waiting-http-baseline':'waiting-official-hint',dmBaselineSource,dmBaselineWait:dmBaselineSource?null:!browserState.officialObserverAttached?'waiting-observer':(dmHintProven||connectionProven)?'waiting-http-baseline':'waiting-official-hint',
      transport:independentLanes&&transport.mode==='push'&&!(lanes.dm&&lanes.social)?{...transport,mode:'http',reason:'connecting'}:transport}
  }
  const laneModes=()=>{const mode=life.status().mode;return Object.fromEntries(['dm','social'].map(name=>[name,mode==='blocked'?'blocked':independentLanes?(lanes[name]?'push':'http'):mode]))}
  return {observe,source,status,laneModes,
    close(){if(closed)return;closed=true;disconnect();browserState={...emptyState(),stopReason:browserState.stopReason||'closed',reloginRequired:browserState.reloginRequired};life.close()}}
}
