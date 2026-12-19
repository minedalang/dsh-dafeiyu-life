/** Cross-channel social send cadence. A proposal never implies authorization.
 * The account-scoped ledger stores hashes + timestamps only, not social content.
 * Synchronous reservations serialize sends between the in-process DM/comment workers.
 */
import {createHash,randomUUID} from 'node:crypto';
import {existsSync,lstatSync,mkdirSync,readFileSync} from 'node:fs';
import {join,dirname} from 'node:path';
import {writeDurableCheckpoint} from './durable-file-lock.mjs';
const UID=/^[1-9]\d{0,18}$/;
const CHANNELS=new Set(['dm','comment','at']);
const DAY=86400000;
const hash=s=>createHash('sha256').update(s).digest('hex').slice(0,40);
export function createSocialInteractionRhythm({dataDir,getAccountUid,now=Date.now,crossChannelMinutes=30,dailyPerPerson=0,getPolicy=null}={}){
  const bounds=(value,low,high,fallback)=>Number.isSafeInteger(Number(value))&&Number(value)>=low&&Number(value)<=high?Number(value):fallback;
  if(!dataDir||typeof getAccountUid!=='function')throw TypeError('account directory and verified identity provider required');
  const file=join(dataDir,'social-rhythm.json');
  const owner=()=>String(getAccountUid()||'');
  // One in-process social write can be active per authenticated account.
  // Persisted unknown outcomes retain their original per-source protection.
  const inFlight=new Map();
  function load(account){
    if(!UID.test(account))throw Error('social-rhythm-account-unverified');
    if(!existsSync(file))return {version:1,accountHash:hash(account),entries:[]};
    const s=lstatSync(file);if(!s.isFile()||s.isSymbolicLink()||s.size>350000)throw Error('unsafe-social-rhythm-file');
    const x=JSON.parse(readFileSync(file,'utf8'));
    if(x.version!==1||x.accountHash!==hash(account)||!Array.isArray(x.entries)||x.entries.length>4000)throw Error('social-rhythm-account-mismatch');
    return x;
  }
  function save(db){
    const dir=dirname(file);mkdirSync(dir,{recursive:true,mode:0o700});
    if(lstatSync(dir).isSymbolicLink())throw Error('unsafe-social-rhythm-dir');
    if(existsSync(file)&&lstatSync(file).isSymbolicLink())throw Error('unsafe-social-rhythm-file');
    const t=now();db.entries=db.entries.filter(x=>x.at>t-2*DAY).slice(-4000);
    const txt=JSON.stringify(db)+'\n';if(Buffer.byteLength(txt)>350000)throw Error('social-rhythm-full');
    writeDurableCheckpoint(file,txt);
  }
  function reserve({uid,channel,burst=false,verifiedReply=false,ownerReply=null,dmEventKey=''}={}){
    const account=owner(),id=String(uid||'');
    if(!UID.test(account)||!UID.test(id)||id===account||!CHANNELS.has(channel))return {ok:false,reason:'invalid-or-unverified-actor'};
    // Read new settings for every reservation, including after a delayed wakeup.
    // Cross-channel cadence remains protected by cooldown and unresolved send transactions.
    // The old per-person daily count is retired; historical values are ignored.
    const policy=typeof getPolicy==='function'?getPolicy()||{}:{};
    const cooldown=bounds(policy.crossChannelMinutes??crossChannelMinutes,0,1440,30);
    const db=load(account),t=now(),key=hash(account+'\0'+id);
    const recent=db.entries.filter(x=>x.uidHash===key&&x.at>t-DAY&&x.state!=='aborted');
    // Only the authenticated inbound owner handlers supply this provenance.
    // All source times must precede the current reservation and follow every
    // unresolved prior result; legacy rows have no source hashes, so their
    // durable settlement time is the conservative boundary. Never bypass an
    // in-flight reservation, or a replay/overlapping inbound batch.
    const sources=Array.isArray(ownerReply?.sources)?ownerReply.sources:[];
    const validSource=s=>typeof s?.id==='string'&&s.id.length>0&&s.id.length<=300&&
      !/[\u0000-\u001f]/.test(s.id)&&Number.isSafeInteger(s.at)&&s.at>0&&s.at<=t;
    const freshOwner=ownerReply?.verified===true&&sources.length>0&&sources.every(validSource);
    const sourceHashes=freshOwner?[...new Set(sources.map(s=>hash(account+'\0'+id+'\0'+(channel==='dm'?'dm':'comment')+'\0'+s.id)))]:[];
    const oldest=freshOwner?Math.min(...sources.map(s=>s.at)):0;
    const unresolved=recent.filter(x=>x.state==='reserved'||x.state==='uncertain');
    const independent=freshOwner&&unresolved.every(x=>x.state==='uncertain'&&Number.isSafeInteger(x.at)&&oldest>x.at&&
      (!Object.hasOwn(x,'sourceHashes')||(Array.isArray(x.sourceHashes)&&x.sourceHashes.length>0&&
        x.sourceHashes.every(h=>typeof h==='string'&&/^[a-f0-9]{40}$/.test(h))&&!x.sourceHashes.some(h=>sourceHashes.includes(h)))));
    if(unresolved.length&&!independent)return {ok:false,reason:'prior-outcome-unresolved'};
    const last=recent.filter(x=>x.state==='sent').at(-1);
    // Cross-channel cadence prevents unsolicited back-to-back contact, NOT a response
    // to a separately verified new incoming comment. Independent platform gates
    // and unresolved send transactions remain in force for all replies.
    if(last&&last.channel!==channel&&t-last.at<cooldown*60_000&&verifiedReply!==true)
      return {ok:false,reason:'cross-channel-cooldown',retryAt:last.at+cooldown*60_000};
    // A same-channel burst is only allowed when the caller explicitly holds a P6
    // authorization; ordinary sends still pass all independent per-channel gates.
    if(inFlight.has(account))return {ok:false,reason:'social-write-in-progress'};
    const reservationId=randomUUID();db.entries.push({id:reservationId,uidHash:key,channel,at:t,state:'reserved',burst:burst===true,...(freshOwner?{sourceHashes}: {}),...(channel==='dm'&&typeof dmEventKey==='string'&&dmEventKey.length>2&&dmEventKey.length<=300?
      {dmEventHash:hash(account+'\0'+dmEventKey)}:{})});save(db);inFlight.set(account,reservationId);
    return {ok:true,id:reservationId,...(unresolved.length&&independent?{independentOwnerReply:true}:{})};
  }
  function settle(id,{outcome,receiptId=''}={}){
    if(!['sent','aborted','uncertain'].includes(outcome))return {ok:false,reason:'invalid-outcome'};
    const db=load(owner()),entry=db.entries.find(x=>x.id===id);
    if(!entry||entry.state!=='reserved')return {ok:false,reason:'not-reserved'};
    if(outcome==='sent'&&!String(receiptId||'').trim())return {ok:false,reason:'missing-platform-receipt'};
    entry.state=outcome;entry.at=now();if(outcome==='sent')entry.receiptHash=hash(owner()+'\0'+receiptId);
    save(db);if(inFlight.get(owner())===id)inFlight.delete(owner());return {ok:true};
  }
  // Called by the authenticated host only AFTER the exact original social
  // send transaction is durably reviewed. No timestamp-only matching, no
  // release of other contacts/channels and no new reservation here.
  function reconcileDm({uid,eventKey,resolution,receiptId=''}={}){
    const account=owner(),id=String(uid||'')
    if(!UID.test(account)||!UID.test(id)||!['reviewed-delivered','reviewed-not-sent'].includes(resolution)||
       typeof eventKey!=='string'||eventKey.length<3||eventKey.length>300)return {ok:false,reason:'invalid-review'}
    const db=load(account),key=hash(account+'\0'+id),event=hash(account+'\0'+eventKey)
    const entries=db.entries.filter(x=>x.uidHash===key&&x.channel==='dm'&&x.dmEventHash===event)
    if(entries.length!==1)return {ok:false,reason:'original-cadence-link-unavailable'}
    const row=entries[0],outcome=resolution==='reviewed-delivered'?'sent':'aborted'
    if(row.state===outcome)return {ok:true,already:true}
    if(!['uncertain','reserved'].includes(row.state)||inFlight.get(account)===row.id)return {ok:false,reason:'cadence-state-changed'}
    if(outcome==='sent'&&!receiptId)return {ok:false,reason:'missing-platform-receipt'}
    row.state=outcome
    if(outcome==='sent')row.receiptHash=hash(account+'\0'+receiptId)
    save(db);return {ok:true}
  }
  function status(){const db=load(owner());return {ok:true,entries:db.entries.length,sent:db.entries.filter(x=>x.state==='sent').length};}
  return {reserve,settle,reconcileDm,status,file};
}
