import {createNotificationLifecycle} from './notification-receive-lifecycle.mjs'

// Host-side handoff for one verified managed receiver, never a remote endpoint
// or a second scheduler. The caller must bind the receiver's expected UID to
// the same account scope and authorize its traffic before starting it.
// No automatic production installation, credential import, or browser launch.
export function createBrowserNotificationHandoff({accountTag,generation}){
  const life=createNotificationLifecycle({accountTag,generation})
  let lease=null,documentGeneration=null,revision=null,closed=false,terminal=false
  let browserState={identity:'unverified',connection:'not-observed',stopReason:null,reloginRequired:false}
  const disconnect=()=>{if(lease)life.disconnect(lease);lease=null;revision=null}
  function observe(state){
    if(closed||terminal)return false
    browserState={identity:state.identity,connection:state.connection,stopReason:state.stopReason||null,reloginRequired:state.reloginRequired===true}
    if(state.stopReason){
      disconnect();terminal=true
      // The browser session and existing HTTP credential are distinct. The
      // host must explicitly resolve the stop before permitting a fallback;
      // in particular platform refusal is not a transport failure.
      if(state.reloginRequired)life.expire();else if(state.stopReason!=='closed')life.deny()
      return false
    }
    if(documentGeneration!==state.generation){disconnect();documentGeneration=state.generation}
    if(state.identity!=='verified'||state.connection!=='receiving'||!state.snapshot?.dm||!state.snapshot?.social){disconnect();return false}
    if(!lease){lease=life.begin();life.ready(lease,{requestCatchUp:true})}
    if(revision===state.counterRevision)return true
    if(!life.accept(lease,state.snapshot))return false
    revision=state.counterRevision;return true
  }
  return {observe,source:scope=>life.source(scope),status:()=>({...browserState,transport:life.status()}),
    close(){if(closed)return;closed=true;life.close()}}
}
