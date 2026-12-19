import {normalizeLifePublicTopic} from './life-opportunities.mjs'
import {selectSearchVideos} from './owner-dm-agent.mjs'
import {verifyLifePublicMetadata} from './life-public-metadata.mjs'
import {projectSharedVideoObservation} from './shared-video-observation.mjs'
import {boundedText} from './context-budget.mjs'
import {planGlobalPreviewFocusCandidates,verifyVideoFocusReview} from './video-focus-review.mjs'
import {videoEvidenceCid,differentVideoSourceCid} from './video-evidence-bundle.mjs'
import {confirmedOwnerCommentReceipt} from './owner-comment-receipt.mjs'
import {extractBiliDmReceiptId} from './dm-send-receipt.mjs'
import {exactSessionOwnerWrite,exactVideoAction} from './life-action-protocol.mjs'
import {extractBvs} from './dm-video-recommendation.mjs'
import {planFocusBatch,hasNewFocusFrameSample} from './video-exploration-budget.mjs'

// Turn-local public evidence only. The host owns current identity, original
// read budgets, resource leases and adapters. No model-defined tool/URL/UID.
export const OWNER_PUBLIC_READS=Object.freeze(['owner_public_search','owner_public_video','owner_public_discussion','owner_public_observe','owner_public_creator','owner_public_creator_videos','owner_public_creator_dynamics','owner_public_focus','owner_recent_actions'])
export const isOwnerPublicRead=kind=>OWNER_PUBLIC_READS.includes(kind)
const text=(v,n)=>boundedText(typeof v==='string'?v:'',n)
const parse=value=>typeof value==='string'?JSON.parse(value):value
const failed=(kind,reason)=>({kind,ok:false,reason})
export function createOwnerDmPublicTools({isCurrent,call,observe,focus,focusTier,isFocusCurrent=()=>true,recentActions,platformActions,sourceText}={}){
  let candidates=selectSearchVideos(extractBvs(sourceText).map(bvid=>({bvid}))),metadata=null,overview=null
  const receipts=[],attemptedVideos=new Set()
  // Preserve actual read facts for later model rounds, independently of the
  // current selectable target. Snapshots never feed the action menu.
  let focusAttempted=false
  const current=()=>{try{return isCurrent?.()===true}catch{return false}}
  const focusCurrent=()=>{try{return isFocusCurrent()===true}catch{return false}}
  const focusCandidates=()=>!focusAttempted&&overview&&metadata&&overview.bvid===metadata.bvid&&typeof focus==='function'&&focusCurrent()&&focusTier?planGlobalPreviewFocusCandidates({bvid:metadata.bvid,overview,maxCandidates:focusTier.candidates}):[]
  const available=()=>current()?['owner_public_search',...(typeof recentActions==='function'?['owner_recent_actions']:[]),...(candidates.some(x=>!attemptedVideos.has(x.bvid))?['owner_public_video']:[]),...(metadata?['owner_public_discussion',...(metadata.authorUid?['owner_public_creator','owner_public_creator_videos','owner_public_creator_dynamics']:[]),...(typeof observe==='function'?['owner_public_observe']:[]),...(focusCandidates().length?['owner_public_focus']:[])]:[])]:[]
  // Only fields from already validated adapters are retained. Keep the
  // search candidates in full (bounded by the original public search menu).
  const actionMenu=()=>current()&&platformActions?platformActions.available(metadata||{}).filter(x=>metadata||['message','dynamic_publish'].includes(x.type)):[]
  const context=()=>{const actions=actionMenu();return current()?{...(actions.length?{platformActions:actions}:{}),candidates:candidates.map(x=>({...x,metadataAttempted:attemptedVideos.has(x.bvid)})),selected:metadata?{...metadata}:null,focusCandidates:focusCandidates().map(x=>({atSeconds:x.atSeconds,startSeconds:x.startSeconds,endSeconds:x.endSeconds})),receipts:receipts.map(x=>({...x}))}:null}
  async function read(kind,choice,turnCurrent=()=>true){
    const live=()=>current()&&turnCurrent()===true
    if(!live()||!available().includes(kind))return failed(kind,'not-current-or-offered')
    const reject=reason=>{const receipt=failed(kind,reason);if(live())receipts.push(receipt);return receipt}
    if(kind!=='owner_recent_actions'&&(!choice||typeof choice!=='object'||Array.isArray(choice)))return reject('invalid-choice')
    let receipt
    try{
      if(kind==='owner_recent_actions'){
        const result=await recentActions(live)
        if(!live())return failed(kind,'authorization-changed')
        receipt=result?.available===true?{kind,ok:true,activity:result}:failed(kind,'activity-unavailable')
      }else if(kind==='owner_public_search'){
        const topic=normalizeLifePublicTopic(choice.topic)
        if(!topic||Object.keys(choice).some(k=>k!=='topic'))return reject('invalid-public-topic')
        // A new search changes the selectable target even when its read fails.
        // Earlier verified facts remain in receipts, never in the action menu.
        candidates=[];metadata=null;overview=null
        const raw=parse(await call('bili_search',{keyword:topic,num:10,order:'totalrank'},live))
        if(!live())return failed(kind,'authorization-changed')
        if(!raw||raw.ok===false||raw.error||raw.keyword!==topic||!Array.isArray(raw.videos)||(raw.code!==undefined&&raw.code!==0))receipt=failed(kind,'search-unverified')
        else{candidates=selectSearchVideos(raw.videos,{limit:5});metadata=null;overview=null;receipt={kind,ok:true,count:candidates.length,videos:candidates.map(x=>({...x}))}}
      }else{
        const bvid=choice.bvid
        if(typeof bvid!=='string'||Object.keys(choice).some(k=>!['bvid',...(kind==='owner_public_focus'?['atSeconds','durationSeconds']:[])].includes(k))||
          (kind==='owner_public_video'?(!candidates.some(x=>x.bvid===bvid)||attemptedVideos.has(bvid)):metadata?.bvid!==bvid))return reject('target-not-offered')
        if(kind==='owner_public_video'){
          attemptedVideos.add(bvid);metadata=null;overview=null
          const raw=parse(await call('bili_video_info',{bvid},live))
          if(!live())return failed(kind,'authorization-changed')
          const proof=verifyLifePublicMetadata(bvid,raw)
          if(!proof.ok)receipt=failed(kind,'metadata-unverified')
          else{overview=null;const data=raw.data||raw;const uid=String(data.author_uid||'');const authorUid=/^[1-9]\d{0,18}$/.test(uid)&&Number.isSafeInteger(Number(uid))?uid:'';metadata={bvid,title:proof.title,description:text(data.desc||data.description,420),author:text(data.author,65),...(authorUid?{authorUid}:{}),watched:false};receipt={kind,ok:true,bvid,video:{...metadata}}}
        }else if(kind==='owner_public_discussion'){
          const raw=parse(await call('bili_comments',{bvid,num:10},live))
          if(!live())return failed(kind,'authorization-changed')
          if(!raw||raw.ok===false||raw.error||raw.status==='partial_failure'||raw.bvid!==bvid||!Array.isArray(raw.comments)||raw.count!==raw.comments.length||raw.count>10)receipt=failed(kind,'discussion-unverified')
          else receipt={kind,ok:true,bvid,count:raw.count,comments:raw.comments.map(row=>text(row?.content,130)).filter(Boolean)}
        }else if(kind==='owner_public_creator'){
          const uid=metadata.authorUid
          const raw=parse(await call('bili_user_info',{uid:Number(uid)},live))
          if(!live())return failed(kind,'authorization-changed')
          receipt=raw&&!raw.error&&raw.ok!==false&&String(raw.uid)===uid&&typeof raw.name==='string'&&raw.name.trim()?{kind,ok:true,bvid,uid,name:text(raw.name,65),sign:text(raw.sign,160)}:failed(kind,'creator-unverified')
        }else if(kind==='owner_public_creator_videos'){
          const uid=metadata.authorUid
          const raw=parse(await call('bili_user_videos',{uid:Number(uid),pn:1,ps:8,order:'pubdate'},live))
          if(!live())return failed(kind,'authorization-changed')
          if(!raw||raw.error||raw.ok===false||String(raw.uid)!==uid||raw.page!==1||!Array.isArray(raw.videos)||raw.count!==raw.videos.length||raw.count>8)receipt=failed(kind,'creator-videos-unverified')
          else{candidates=selectSearchVideos(raw.videos,{limit:5});receipt={kind,ok:true,bvid,uid,count:candidates.length,videos:candidates.map(x=>({...x}))}}
        }else if(kind==='owner_public_creator_dynamics'){
          const uid=metadata.authorUid
          const raw=parse(await call('bili_user_dynamics',{uid:Number(uid)},live))
          if(!live())return failed(kind,'authorization-changed')
          if(raw?.ok!==true||String(raw.uid)!==uid||!Array.isArray(raw.dynamics)||raw.count!==raw.dynamics.length||raw.count>8||
            raw.dynamics.some(x=>String(x?.authorUid)!==uid||typeof x?.dynamicId!=='string'||!(/^[1-9][0-9]{5,19}$/.test(x.dynamicId)))||new Set(raw.dynamics.map(x=>x.dynamicId)).size!==raw.count)receipt=failed(kind,'creator-dynamics-unverified')
          else receipt={kind,ok:true,bvid,uid,count:raw.count,...(Number.isSafeInteger(raw.sourceCount)&&raw.sourceCount>=raw.count?{sourceCount:raw.sourceCount}:{}),...(typeof raw.hasMore==='boolean'?{hasMore:raw.hasMore}:{}),...(typeof raw.hasOffset==='boolean'?{hasOffset:raw.hasOffset}:{}),...(raw.count===0?{status:"empty-unverified",note:"匿名公开读取未返回内容，不能证明作者没有动态。"}:{}),dynamics:raw.dynamics.map(x=>({dynamicId:x.dynamicId,authorUid:uid,kind:text(x.kind,60),text:text(x.text,420),title:text(x.title,100)}))}
        }else if(kind==='owner_public_focus'){
          const anchors=focusCandidates()
          const globalBytes=Math.floor(Math.max(0,Number(overview?.visual?.sampling?.transport_response_bytes_this_run)||Number(overview?.visual?.sampling?.sprite_bytes)||0))
          // Same per-video limits as the existing post-overview focus path.
          // The original social read runtime allows this distinct kind once.
          const planned=planFocusBatch({targets:[{atSeconds:choice.atSeconds,durationSeconds:choice.durationSeconds}],candidates:anchors,tier:focusTier,usage:{bytes:globalBytes},videoDurationSeconds:Number(overview?.info?.duration)})
          if(!planned.ok)return reject(planned.reason)
          focusAttempted=true
          const visualLive=()=>live()&&focusCurrent()
          const plan={...planned.plans[0],status:'ready',networkBudgetBytes:planned.remaining.bytes}
          const result=await focus({bvid,plan,frameBudgetLimit:planned.remaining.frames},visualLive)
          if(!visualLive())return failed(kind,'authorization-changed')
          const proof=result?.ok===true&&result.bvid===bvid?verifyVideoFocusReview({bvid,plan,result:result.visual,evidence:result.videoEvidence}):null
          if(!proof||proof.frameCount>planned.remaining.frames||!hasNewFocusFrameSample(proof.frameTimesMs,[],Number(overview.info.duration)))receipt=failed(kind,'focus-unverified')
          else{const overviewCid=videoEvidenceCid(overview.videoEvidence.sources.find(x=>x.kind==='preview_frames')?.cid);receipt={kind,ok:true,bvid,visualObserved:true,fullPlayback:false,visualEvidenceKind:result.visual.status==='cached'?'cached':'fresh',frameCount:proof.frameCount,frameTimesMs:proof.frameTimesMs,startMs:proof.startMs,endMs:proof.endMs,...(proof.cid?{cid:proof.cid}:{}),sourceRelation:differentVideoSourceCid(overviewCid,proof.cid)?'different-part':overviewCid&&proof.cid?'same-part':'unknown-part',visualSource:proof.source,visualDescription:text(proof.description,380)}}
        }else if(kind==='owner_public_observe'){
          const result=await observe(bvid,live)
          if(!live())return failed(kind,'authorization-changed')
          const proof=projectSharedVideoObservation(result,bvid)
          // Never forward raw model/SDK diagnostics or claim full playback.
          const {visualFailure,reason,...publicProof}=proof
          overview=proof.visualObserved?result:null
          metadata={...metadata,watched:proof.visualObserved===true}
          const cid=proof.visualObserved?videoEvidenceCid(result.videoEvidence.sources.find(x=>x.kind==='preview_frames'||x.kind==='decoded_video_frames')?.cid):''
          receipt={kind,ok:proof.verified===true,...publicProof,...(cid?{cid}:{}),...(!proof.visualObserved?{visualUnavailable:true}:{}),...(!proof.verified?{reason:'observation-unverified'}:{})}
        }
      }
    }catch{receipt=failed(kind,'read-unavailable')}
    if(!live())return failed(kind,'authorization-changed')
    if(!receipt)return failed(kind,'not-offered')
    receipts.push(receipt)
    return receipt
  }
  // A write is NOT a read kind. Only the terminal Life choice can reach this adapter.
  const act=(choice,turnCurrent)=>platformActions&&current()&&(Array.isArray(choice)?choice:[choice]).every(x=>actionMenu().some(y=>y.type===x?.type&&(x.type==='message'?y.uid===x.uid:x.type==='dynamic_publish'?y.draftId===x.draftId:y.bvid===x.bvid)))?platformActions.execute(choice,metadata,()=>current()&&turnCurrent()===true):Promise.resolve({ok:false,status:'not-sent'})
  return {available,context,read,act}
}

// Reuse the original owner-DM durable claim and manual platform tools. The
// same Life choice matches the authenticated current request AND accepts the
// exact action. No external text or guessed target can authorize a write.
export function createOwnerDmPlatformActions({source,allowed,ledger,dispatch,prepare,verify,settle,onConfirmedMessage=async()=>{},friendTargets=()=>[],draftTargets=()=>[],publishDraft}={}){
  let closed=false
  const mentionsUid=(value,uid)=>{
    if(!/^[1-9][0-9]{0,18}$/.test(uid))return false
    const s=String(value||'')
    for(let i=s.indexOf(uid);i>=0;i=s.indexOf(uid,i+uid.length))if(!/[0-9]/.test(s[i-1]||'')&&!/[0-9]/.test(s[i+uid.length]||''))return true
    return false
  }
  const permitted=(type,target)=>{try{return allowed?.(type,target)===true}catch{return false}}
  const available=metadata=>{
    if(closed)return []
    const videos=metadata?.bvid?['like','collect','follow','comment_publish'].filter(type=>permitted(type,metadata.bvid)&&(type!=='follow'||Boolean(metadata.authorUid))).map(type=>({type,bvid:metadata.bvid,...(type==='follow'?{authorUid:metadata.authorUid}:{})})):[]
    const friends=friendTargets().filter(x=>typeof x?.uid==='string'&&Number.isSafeInteger(Number(x.uid))&&mentionsUid(source?.text,x.uid)&&permitted('message',x.uid)).map(x=>({type:'message',uid:x.uid}))
    const drafts=(permitted('dynamic_publish')?draftTargets(String(source?.text||'')):[]).filter(x=>x?.id&&typeof x.text==='string'&&String(source?.text||'').includes(x.id)&&permitted('dynamic_publish',x.id)).map(x=>({type:'dynamic_publish',draftId:x.id,text:x.text}))
    return [...videos,...friends,...drafts]
  }
  const denied={ok:false,status:'not-sent'}
  function plan(choice,metadata,menu){
    if(!choice||typeof choice!=='object'||Array.isArray(choice)||choice.requestMatches!==true||
      typeof choice.quote!=='string'||!choice.quote.trim()||!String(source?.text||'').includes(choice.quote))return null
    const {type,bvid,uid,draftId,folderTitle,text:body}=choice
    const fields=['type','quote','requestMatches',...(type==='message'?['uid','text']:type==='dynamic_publish'?['draftId','text']:['bvid',...(type==='collect'?['folderTitle']:type==='comment_publish'?['text']:[])])]
    if(Object.keys(choice).some(k=>!fields.includes(k)))return null
    const offered=menu.find(x=>x.type===type&&(type==='message'?x.uid===uid:type==='dynamic_publish'?x.draftId===draftId:x.bvid===bvid))
    if(!offered)return null
    const reason='主人私信明确委托，Life 自主接受'
    let target,kind,payload,identity
    if(type==='dynamic_publish'){
      if(typeof publishDraft!=='function'||!choice.quote.includes(draftId)||body!==offered.text||!choice.quote.includes(body))return null
      kind='write_dynamic';payload={draftId,text:body};identity={type,draftId}
    }else if(type==='message'){
      if(typeof body!=='string'||!mentionsUid(choice.quote,uid)||!choice.quote.includes(body))return null
      target=exactSessionOwnerWrite({tool:'bili_send_message_manual',args:{receiver_uid:Number(uid),text:body,confirm:true}})
      kind='dm_reply';payload={uid,targetKey:'',text:body};identity={type,uid}
    }else{
      if(type==='collect'&&(typeof folderTitle!=='string'||!folderTitle.trim()||folderTitle!==folderTitle.trim()||!choice.quote.includes(folderTitle)))return null
      if(type==='comment_publish'&&(typeof body!=='string'||!choice.quote.includes(body)))return null
      kind=type==='comment_publish'?'video_comment':'video_'+type
      payload={target:bvid,commentText:type==='comment_publish'?body:''};identity={type,bvid}
      if(!exactVideoAction({kind,...payload}))return null
      target=exactSessionOwnerWrite(type==='like'?{tool:'bili_video_like_manual',args:{bvid,reason}}:
        type==='collect'?{tool:'bili_video_collect_manual',args:{bvid,folder_title:folderTitle,create_folder:false,reason,confirm:true}}:
        type==='comment_publish'?{tool:'bili_reply_manual',args:{bvid,text:body,rpid:0,root:0,confirm:true}}:
        {tool:'bili_follow_creator_manual',args:{bvid,reason,confirm:true,expected_author_uid:metadata.authorUid}})
    }
    return target||kind==='write_dynamic'?{type,kind,payload,target,identity,folderTitle,authorUid:metadata?.authorUid}:null
  }
  async function execute(choice,metadata,isCurrent){
    const liveFor=p=>{try{return isCurrent?.()===true&&permitted(p.type,p.identity.uid||p.identity.draftId||p.identity.bvid)}catch{return false}}
    if(closed||typeof prepare!=='function'||typeof verify!=='function'||typeof settle!=='function')return denied
    const group=Array.isArray(choice),choices=group?choice:[choice]
    if(!choices.length||choices.length>4||group&&choices.length<2||new Set(choices.map(x=>x?.type)).size!==choices.length)return denied
    const menu=available(metadata),plans=choices.map(x=>plan(x,metadata,menu))
    if(plans.some(p=>!p||!liveFor(p)))return denied
    closed=true
    let claim,final=denied,receipts=[]
    try{
      for(let i=0;i<plans.length;i++){
        const p=plans[i],{type,kind,payload,target,identity}=p,live=()=>liveFor(p)
        let proof,submitted=false,receipt={...denied,...identity}
        try{
          if(!live())break
          const approved=await prepare(kind,payload,live)
          proof=approved?.proof
          if(approved?.ok===true&&proof&&live()){
            if(!claim)claim=ledger.claim({uid:source.uid,messageId:source.messageId,timestampMs:source.timestampMs,action:{type:plans[0].type},...(group?{actions:plans.map(x=>({type:x.type}))}:{}),enabled:live()})
            if(claim?.ok===true&&(!group||ledger.updateChild(claim.key,i,'started'))){
              const consume=()=>{if(submitted||!live()||verify(proof,kind,payload)!==true||!live())return false;submitted=true;return true}
              const raw=parse(kind==='write_dynamic'?await publishDraft(payload,live,consume):await dispatch(target.tool,target.args,{isCurrent:live,beforeDispatch:(tool,args)=>{
                const actual=exactSessionOwnerWrite({tool,args})
                return !!actual&&JSON.stringify(actual)===JSON.stringify(target)&&consume()
              }}))
              if(submitted){
                let verified=false,accepted=false
                if(type==='dynamic_publish'){verified=raw?.ok===true&&raw.status==='confirmed'&&raw.verified===true;accepted=raw?.ok===true&&raw.status==='published'}
                else if(type==='message')verified=raw?.ok===true&&raw.action==='dm'&&String(raw.receiver_uid)===identity.uid&&raw.receipt?.success===true&&Boolean(extractBiliDmReceiptId(raw.receipt))
                else verified=raw?.ok===true&&raw.bvid===identity.bvid&&(type==='like'?raw.liked===true:type==='collect'?raw.collected===true&&raw.folder===p.folderTitle:type==='follow'?raw.action==='follow'&&String(raw.uid)===p.authorUid:confirmedOwnerCommentReceipt(raw,'comment').ok)
                receipt={ok:verified,status:verified?'verified':accepted?'accepted-unverified':type==='dynamic_publish'&&raw?.ok===false&&raw.status==='not-sent'?'not-sent':'uncertain',...identity}
                if(verified&&type==='message'){
                  const receiptId=extractBiliDmReceiptId(raw.receipt)
                  if(receiptId)try{await onConfirmedMessage({uid:identity.uid,text:payload.text,receiptId,sourceMessageId:String(source?.messageId||''),at:Date.now()})}catch{}
                }
              }
            }
          }
        }catch{if(submitted)receipt={ok:false,status:'uncertain',...identity}}
        finally{
          // Preserve the original physical ledger even if account handoff makes the Life proof un-settleable.
          if(claim?.ok===true&&group)try{if(!ledger.updateChild(claim.key,i,receipt.status))receipt={ok:false,status:submitted?'uncertain':'not-sent',...identity}}catch{receipt={ok:false,status:submitted?'uncertain':'not-sent',...identity}}
          if(claim?.ok===true&&!group)try{ledger.finish(claim.key,{ok:receipt.ok,uncertain:['uncertain','accepted-unverified'].includes(receipt.status),summary:receipt.status})}catch{receipt={ok:false,status:submitted?'uncertain':'not-sent',...identity}}
          if(proof)try{if(settle(proof,receipt.status)!==true)receipt={ok:false,status:submitted?'uncertain':'not-sent',...identity}}catch{receipt={ok:false,status:submitted?'uncertain':'not-sent',...identity}}
        }
        receipts.push(receipt)
        if(!receipt.ok)break
      }
      if(group){const complete=receipts.length===plans.length&&receipts.every(x=>x.ok);final={ok:complete,status:complete?'verified':receipts.at(-1)?.ok===false?receipts.at(-1).status:'not-sent',actions:[...receipts,...plans.slice(receipts.length).map(p=>({ok:false,status:'not-sent',...p.identity}))]}}
      else final=receipts[0]||denied
    }finally{
      if(group&&claim?.ok===true)try{ledger.finish(claim.key,{ok:final.ok,uncertain:['uncertain','accepted-unverified'].includes(final.status),summary:final.status})}catch{final={...final,ok:false,status:'uncertain'}}
    }
    return final
  }
  return {available,execute}
}
