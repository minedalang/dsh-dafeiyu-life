// Transport-neutral receive lifecycle for a trusted, authorized adapter.
// No credentials, remote URLs, platform protocol or write capability.
// The caller owns transport creation and verified authentication; the
// scheduler remains the sole persistent counter/discovery ledger.
export function createNotificationLifecycle({accountTag,generation}) {
  let mode='http', reason='initial', credential='verified', lease=null, pending=null, hints=null, catchUp=null,refresh={dm:null,social:null}, closed=false
  const invalidate=()=>{lease=null;pending=null;hints=null;catchUp=null;refresh={dm:null,social:null}}
  const current=token=>!closed&&token!==null&&token===lease&&credential==='verified'&&mode!=='blocked'
  function begin(){
    if(closed||credential!=='verified'||mode==='blocked')throw Error('notification source explicitly blocked or credentials not verified')
    invalidate();mode='http';reason='connecting';lease=Object.freeze({});return lease
  }
  function ready(token,{requestCatchUp=false}={}){
    if(!current(token))return false
    if(mode==='push')return true
    mode='push';reason='connected'
    // One obligation per verified connection, not one per heartbeat/frame.
    if(requestCatchUp===true)catchUp=Object.freeze({})
    return true
  }
  function accept(token,snapshot,{verifiedObservation=false}={}){
    if(!current(token)||(mode!=='push'&&!(verifiedObservation&&mode==='http'&&reason==='connecting')))return false
    // Input is a normalized counter snapshot from the trusted adapter, not raw frames.
    if(!snapshot||typeof snapshot!=='object'||(!snapshot.dm&&!snapshot.social))return false
    // Independent completed counter responses may arrive between scheduler
    // ticks. Merge only the newly observed lanes; a receipt for the old
    // pending object must not acknowledge an update to either lane.
    pending={...pending,...(snapshot.dm?{dm:structuredClone(snapshot.dm)}:{}),...(snapshot.social?{social:structuredClone(snapshot.social)}:{})};return true
  }
  // A trusted adapter may know that a category changed without knowing its
  // unread count. Coalesce those facts, not raw frames or message bodies.
  function acceptHint(token,category,{verifiedObservation=false}={}){
    if(!current(token)||(mode!=='push'&&!(verifiedObservation&&mode==='http'&&reason==='connecting'))||!['dm','replies','mentions'].includes(category))return false
    hints={...hints,[category]:true};return true
  }
  function requestRefresh(token,revision,{verifiedObservation=false}={}){
    if(!current(token)||(mode!=='push'&&!(verifiedObservation&&mode==='http'&&reason==='connecting'))||!Number.isSafeInteger(revision)||revision<=0)return false
    refresh={dm:revision,social:revision};return true
  }
  function completeRefresh(token,lane,revision){
    if(!current(token)||(mode!=='push'&&!(mode==='http'&&reason==='connecting'))||!['dm','social'].includes(lane)||!Number.isSafeInteger(revision)||refresh[lane]===null||revision!==refresh[lane])return false
    refresh={...refresh,[lane]:null};return true
  }
  function disconnect(token){if(!current(token))return false;invalidate();mode='http';reason='transport-disconnected';return true}
  function expire(){if(closed||reason==='platform-denied')return;invalidate();credential='expired';mode='blocked';reason='credential-expired'}
  function deny(){if(closed)return;invalidate();mode='blocked';reason='platform-denied'}
  function reverify(scope){
    // Only a fresh, trusted authentication result for the same binding may recover auth.
    // A platform denial remains a separate restriction; never cleared by login alone.
    if(closed||reason==='platform-denied'||scope?.accountTag!==accountTag||scope?.generation!==generation||scope?.verified!==true)return false
    if(credential!=='expired')return false
    invalidate();credential='verified';mode='http';reason='credential-reverified';return true
  }
  function source(scope,{independentCatchUp=false}={}){
    if(scope?.tag!==accountTag||scope?.generation!==generation||closed)return null
    const snapshot=pending,changes=hints,compensation=catchUp,token=lease,refreshReceipt=refresh
    // A read is not a receipt. Retain the latest snapshot until the original
    // scheduler has recorded both enabled lanes in its account-scoped ledger.
    // An old receipt cannot clear a newer snapshot or another connection.
    const acknowledge=()=>{
      if((!snapshot&&!changes&&!compensation&&!independentCatchUp)||!current(token)||pending!==snapshot||hints!==changes||catchUp!==compensation)return false
      pending=null;hints=null;catchUp=null;return true
    }
    return {accountTag,generation,dm:{mode,snapshot:structuredClone(snapshot?.dm??null)},social:{mode,snapshot:structuredClone(snapshot?.social??null)},hints:changes?{...changes}:null,...(compensation?{catchUp:true}:{}),...(refreshReceipt.dm!==null||refreshReceipt.social!==null?{refresh:{...refreshReceipt},refreshKey:token,completeRefresh:lane=>completeRefresh(token,lane,refreshReceipt[lane])}:{}),acknowledge}
  }
  function close(){closed=true;invalidate();mode='blocked';reason='closed'}
  return {begin,ready,accept,acceptHint,requestRefresh,completeRefresh,disconnect,expire,deny,reverify,source,close,status:()=>({mode,reason,credential})}
}
