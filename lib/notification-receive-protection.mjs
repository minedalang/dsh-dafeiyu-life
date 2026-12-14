// Host-owned persistent receive protection. Keep the previous filename and
// format so an upgrade cannot erase restrictions or transplant them to another account.
import {randomUUID} from 'node:crypto'
import {readLocalConfig,writeLocalConfig} from './state.mjs'
const binding=key=>typeof key==='string'&&key.lastIndexOf(':')>0?key.slice(0,key.lastIndexOf(':')):null
const readKinds=new Set(['dm-list','dm-delta','dm-unread','social-unread','dm-messages','browser-ack-sessions','mcp:bili_received_replies','mcp:bili_received_at_and_likes','websocket-handshake','identity-nav','notification-counter'])
const safeRefusal=d=>d&&readKinds.has(d.kind)?{kind:d.kind,status:[403,412,429,200].includes(d.status)?d.status:null,code:[-412,-352,-509,429,403,412].includes(d.code)?d.code:null}:null
function decode(r){
  if(!binding(r?.key)||typeof r.reason!=='string')throw Error('invalid-receive-restriction')
  return {key:r.key,tag:typeof r.tag==='string'?r.tag:null,reason:r.reason,stopReason:typeof r.stopReason==='string'?r.stopReason:null,at:Number.isSafeInteger(r.at)&&r.at>0?r.at:null,detail:safeRefusal(r.detail)}
}
export function createNotificationReceiveProtection({file,getAccount,getAccountTag,now=Date.now,onDiagnostic=()=>{}}){
  const records=new Map();let current=null,invalid=false,offer=null,claim=null
  try{
    const saved=readLocalConfig(file)
    if(saved.otherPlatformRestrictions!==undefined){
      if(!Array.isArray(saved.otherPlatformRestrictions))throw Error('invalid-receive-restrictions')
      for(const raw of saved.otherPlatformRestrictions){const r=decode(raw);if(r.reason!=='platform-denied'||records.has(binding(r.key)))throw Error('invalid-receive-restrictions');records.set(binding(r.key),r)}
    }
    if(saved.state==='restricted'){current=decode(saved);if(current.reason==='platform-denied')records.set(binding(current.key),current)}
  }catch{invalid=true}
  const account=()=>{try{const a=getAccount();if(a?.blocked||!a?.activeUid||!a?.characterId)return null;return {key:`${a.characterId}:${a.activeUid}:${a.generation}`,generation:a.generation,tag:getAccountTag()}}catch{return null}}
  const matches=(scope,a)=>Boolean(a&&scope?.tag===a.tag&&scope?.generation===a.generation)
  const protection=()=>{const a=account();return a&&(invalid?{reason:'receive-preference-unavailable'}:current?.key===a.key?current:records.get(binding(a.key))??null)}
  const source=scope=>{const a=account();return matches(scope,a)&&protection()?{accountTag:a.tag,generation:a.generation,dm:{mode:'blocked'},social:{mode:'blocked'}}:null}
  const persist=(next,entries)=>{
    if(invalid)return false
    try{writeLocalConfig(file,{...(next?{state:'restricted',...next}:{state:'disabled',key:null}),otherPlatformRestrictions:[...entries.values()].filter(r=>next?.reason!=='platform-denied'||binding(r.key)!==binding(next.key))});return true}catch{invalid=true;return false}
  }
  const record=(scope,reason,code)=>{
    const a=account();if(!matches(scope,a))return false
    const kind=reason==='credential-expired'?'login-required':reason==='account-notification-mismatch'?'account-mismatch':'platform-denied'
    current=decode({key:a.key,tag:a.tag,reason:kind,stopReason:reason,at:now(),detail:{kind:'websocket-handshake',code}})
    if(kind==='platform-denied')records.set(binding(a.key),current)
    offer=null;claim=null;persist(current,records)
    try{onDiagnostic('实时接收保护：'+reason+'；不自动重试或 HTTP 降级')}catch{}
    return true
  }
  // Preserve the old explicit, single-attempt recovery requirement. It is not
  // an authorization to resume HTTP. The existing native protocol must prove
  // same-account reception first; durable clearing is the final commit.
  const recoveryOffer=()=>{
    const a=account(),p=protection();if(!a||invalid||p?.reason!=='platform-denied'||claim)return null
    if(offer?.key!==a.key||offer?.record!==p)offer={key:a.key,record:p,id:randomUUID()}
    return offer.id
  }
  const claimRecovery=(scope,id)=>{
    const a=account();if(!matches(scope,a)||!id||recoveryOffer()!==id)return null
    claim=offer;offer=null;return claim
  }
  const finishRecovery=(scope,token,proved)=>{
    if(!token||claim!==token)return false
    claim=null;offer=null
    const a=account();if(!proved||invalid||!matches(scope,a)||a.key!==token.key||protection()!==token.record)return false
    const nextRecords=new Map(records);nextRecords.delete(binding(a.key));const next=current&&binding(current.key)!==binding(a.key)?current:null
    if(!persist(next,nextRecords))return false
    current=next;records.clear();for(const [key,row] of nextRecords)records.set(key,row);return true
  }
  const diagnostics=()=>{const p=protection();return p?{phase:'blocked',reason:p.stopReason??p.reason,receiveRestriction:{at:p.at??null,detail:p.detail??null}}:{phase:'http'}}
  return {protected:()=>Boolean(protection()),source,record,diagnostics,recoveryOffer,claimRecovery,finishRecovery}
}
