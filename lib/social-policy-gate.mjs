/** Channel-specific identity/authority. This is NOT an AI decision engine. */
import {interactionRepliesAllowed} from './runtime-controls.mjs'
import {socialTier} from './social-tier.mjs'
import {normalizeFriendDirectory} from './friend-directory.mjs'
const UID=/^[1-9]\d{0,18}$/
// Old strict approval is a retired configuration, not a live social workflow.
// Do not silently turn an old restrictive configuration into free chat. A
// saved modern mode (strict=false) is the only new stranger consent.
export function currentDmConsent(config={}){
 const retiredStrict=config.dmApprovalEnabled===true
 return {strangerEnabled:!retiredStrict&&(config.dmStrangerAutonomyEnabled===true||config.dmStrangerOnce===true),
   legacyStrangerOnce:!retiredStrict&&config.dmStrangerOnce===true&&config.dmStrangerAutonomyEnabled!==true,
   approvalEnabled:false,approvalRetired:true,retiredStrict}
}
export function createSocialPolicyGate({getConfig=()=>({})}={}){
 const current=()=>getConfig()||{}
 const actor=uid=>{const c=current(),id=String(uid||'');const role=UID.test(id)?socialTier(id,c.dmOwnerUid,c.friendDirectory):'unverified';
   let friend=null;try{friend=JSON.parse(normalizeFriendDirectory(c.friendDirectory)).find(f=>f.uid===id)||null}catch{}
   return {uid:id,role,friend:role==='friend'?friend:null}}
 const canTrustComment=({uid,kind})=>{const {role,friend}=actor(uid),c=current();return role==='owner'?c.ownerCommentAgentEnabled===true:
   role==='friend'&&(kind==='at'?c.commentAtEnabled===true&&friend?.atInvite===true:c.commentWatchReplies===true)}
 const canLearn=({uid,kind})=>{const {role,friend}=actor(uid);return role==='friend'&&(kind!=='at'||friend?.atInvite===true)}
 // DM willingness is decided by the model, but sending permission is not.
 // Relationship/familiarity never grants DM write access: trusted DM allow-list,
 // or the owner's stranger-DM consent is required. Historical approvals are not grants.
 const canSendDm=({uid,trusted=false,strangerEnabled=false,approvalEnabled=false,
   contactOptedOut=false,strangerReplies=0,strangerMaxReplies=1,legacyStrangerOnce=false}={})=>{
   const id=String(uid||''),role=actor(id).role,c=current()
   if(!UID.test(id))return {allowed:false,reason:'invalid-uid',role:'unverified'}
   if(contactOptedOut===true)return {allowed:false,reason:'recipient-opted-out',role}
   if(c.masterEnabled!==true)return {allowed:false,reason:'master-disabled',role}
   if(!interactionRepliesAllowed(c))return {allowed:false,reason:'interaction-replies-paused',role}
   if(c.dmWatch!==true)return {allowed:false,reason:'dm-watch-disabled',role}
   if(trusted===true)return {allowed:true,reason:'trusted-dm',role}
   if(strangerEnabled!==true)return {allowed:false,reason:'stranger-dm-not-authorized',role}
   if(approvalEnabled===true)return {allowed:false,reason:'stranger-dm-not-authorized',role}
   if(legacyStrangerOnce===true&&Number(strangerReplies)>=Math.max(1,Number(strangerMaxReplies)||1))
     return {allowed:false,reason:'legacy-stranger-reply-limit',role}
   return {allowed:true,reason:'stranger-autonomy-consented',role}
 }
 // Unsolicited private contact is NOT an incoming-DM reply permission.
 // An existing whitelist opt-in is preserved, while outreach to a non-roster
 // person requires a new explicit owner grant and established private history.
 const canInitiateDm=({uid,dmOpenness='' }={})=>{
   const {role,friend}=actor(uid),c=current(),state=String(dmOpenness||'')
   if(!UID.test(String(uid||'')))return {allowed:false,reason:'invalid-uid'}
   if(!interactionRepliesAllowed(c)||c.masterEnabled!==true||c.dmWatch!==true||c.lifeAgentMode!=='active')
     return {allowed:false,reason:'outreach-system-disabled'}
   if(state!=='established')return {allowed:false,reason:'private-relationship-not-established'}
   if(role==='owner')return {allowed:false,reason:'owner-outreach-is-separate'}
   const legacy=c.lifeProactiveFriendDmEnabled===true&&role==='friend'&&friend?.dm===true
   const natural=c.lifeNaturalDmOutreachEnabled===true
   if(!legacy&&!natural)return {allowed:false,reason:'outreach-not-authorized'}
   return {allowed:true,reason:legacy?'existing-whitelist-outreach-grant':'natural-private-outreach-grant'}
 }
 const memoryScope=({uid,kind})=>actor(uid).role==='owner'&&kind==='dm'?'owner-private':'public-social'
 // Relationship familiarity is public, UID-scoped metadata, not friend authorization.
 const canViewRelationship=({uid,kind})=>kind==='comment'&&actor(uid).role!=='unverified'
 const canViewIdentity=({uid,kind})=>['owner','friend'].includes(actor(uid).role)&&kind==='dm'
 const shouldReadHot=({kind})=>kind==='at' // all valid @ invitations, not only friends
 return {actor,canTrustComment,canLearn,canSendDm,canInitiateDm,memoryScope,canViewRelationship,canViewIdentity,shouldReadHot}
}
