import {normalizeLifePublicTopic} from './life-opportunities.mjs'
import {selectSearchVideos} from './owner-dm-agent.mjs'
import {verifyLifePublicMetadata} from './life-public-metadata.mjs'
import {projectSharedVideoObservation} from './shared-video-observation.mjs'
import {boundedText} from './context-budget.mjs'
import {planGlobalPreviewFocusCandidates,verifyVideoFocusReview} from './video-focus-review.mjs'
import {videoEvidenceCid,differentVideoSourceCid} from './video-evidence-bundle.mjs'
import {exactSessionOwnerWrite} from './life-action-protocol.mjs'
import {extractBvs} from './dm-video-recommendation.mjs'
import {planFocusBatch,hasNewFocusFrameSample} from './video-exploration-budget.mjs'

// Turn-local public evidence only. The host owns current identity, original
// read budgets, resource leases and adapters. No model-defined tool/URL/UID.
export const OWNER_PUBLIC_READS=Object.freeze(['owner_public_search','owner_public_video','owner_public_discussion','owner_public_observe','owner_public_creator','owner_public_creator_videos','owner_public_focus','owner_recent_actions'])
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
  const available=()=>current()?['owner_public_search',...(typeof recentActions==='function'?['owner_recent_actions']:[]),...(candidates.some(x=>!attemptedVideos.has(x.bvid))?['owner_public_video']:[]),...(metadata?['owner_public_discussion',...(metadata.authorUid?['owner_public_creator','owner_public_creator_videos']:[]),...(typeof observe==='function'?['owner_public_observe']:[]),...(focusCandidates().length?['owner_public_focus']:[])]:[])]:[]
  // Only fields from already validated adapters are retained. Keep the
  // search candidates in full (bounded by the original public search menu).
  const actionMenu=()=>current()&&metadata&&platformActions?platformActions.available(metadata):[]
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
  const act=(choice,turnCurrent)=>platformActions&&metadata&&current()?platformActions.execute(choice,metadata,()=>current()&&turnCurrent()===true):Promise.resolve({ok:false,status:'not-sent'})
  return {available,context,read,act}
}

// Reuse the original owner-DM durable claim and manual platform tools. The
// same Life choice matches the authenticated current request AND accepts the
// exact action. No external text or guessed target can authorize a write.
export function createOwnerDmPlatformActions({source,allowed,ledger,dispatch,prepare,verify,settle}={}){
  let closed=false
  const available=metadata=>!closed&&metadata?.bvid?['like','collect','follow'].filter(type=>allowed?.(type)===true&&
    (type!=='follow'||Boolean(metadata.authorUid))).map(type=>({type,bvid:metadata.bvid,...(type==='follow'?{authorUid:metadata.authorUid}:{})})):[]
  async function execute(choice,metadata,isCurrent){
    const denied={ok:false,status:'not-sent'}
    const live=()=>{try{return isCurrent?.()===true&&allowed?.(choice?.type)===true}catch{return false}}
    if(closed||!live()||!choice||typeof choice!=='object'||Array.isArray(choice)||choice.requestMatches!==true||
      typeof choice.quote!=='string'||!choice.quote.trim()||!String(source?.text||'').includes(choice.quote)||
      Object.keys(choice).some(k=>!['type','bvid','quote','requestMatches',...(choice.type==='collect'?['folderTitle']:[])].includes(k))||
      !available(metadata).some(x=>x.type===choice.type&&x.bvid===choice.bvid))return denied
    const {type,bvid}=choice
    const reason='主人私信明确委托，Life 自主接受'
    const folderTitle=choice.folderTitle
    // No guessed private folder, implicit folder creation, or user text sent
    // as a platform diagnostic. Existing sender checks unique existing folder.
    if(type==='collect'&&(typeof folderTitle!=='string'||!folderTitle.trim()||folderTitle!==folderTitle.trim()||!choice.quote.includes(folderTitle)))return denied
    const target=exactSessionOwnerWrite(type==='like'?{tool:'bili_video_like_manual',args:{bvid,reason}}:
      type==='collect'?{tool:'bili_video_collect_manual',args:{bvid,folder_title:folderTitle,create_folder:false,reason,confirm:true}}:
      {tool:'bili_follow_creator_manual',args:{bvid,reason,confirm:true,expected_author_uid:metadata.authorUid}})
    if(!target||!live()||typeof prepare!=='function'||typeof verify!=='function'||typeof settle!=='function')return denied
    closed=true
    let claim,proof,submitted=false,receipt=denied
    const kind='video_'+type,payload={target:bvid,commentText:''}
    try{
      const approved=await prepare(kind,payload,live)
      proof=approved?.proof
      if(approved?.ok!==true||!proof||!live())return denied
      claim=ledger.claim({uid:source.uid,messageId:source.messageId,timestampMs:source.timestampMs,action:{type},enabled:live()})
      if(claim?.ok!==true)return denied
      const consume=(tool,args)=>{
        const actual=exactSessionOwnerWrite({tool,args})
        if(submitted||!live()||!actual||JSON.stringify(actual)!==JSON.stringify(target)||verify(proof,kind,payload)!==true||!live())return false
        submitted=true;return true
      }
      const raw=parse(await dispatch(target.tool,target.args,{isCurrent:live,beforeDispatch:consume}))
      if(submitted){
        const verified=raw?.ok===true&&raw.bvid===bvid&&(type==='like'?raw.liked===true:
          type==='collect'?raw.collected===true&&raw.folder===folderTitle:raw.action==='follow'&&String(raw.uid)===metadata.authorUid)
        receipt={ok:verified,status:verified?'verified':'uncertain',type,bvid}
      }
    }catch{if(submitted)receipt={ok:false,status:'uncertain',type,bvid}}
    finally{
      if(claim?.ok===true)try{ledger.finish(claim.key,{ok:receipt.ok,uncertain:receipt.status==='uncertain',summary:receipt.status})}catch{receipt={ok:false,status:submitted?'uncertain':'not-sent',type,bvid}}
      if(proof)try{if(settle(proof,receipt.status)!==true)receipt={ok:false,status:submitted?'uncertain':'not-sent',type,bvid}}catch{receipt={ok:false,status:submitted?'uncertain':'not-sent',type,bvid}}
    }
    return receipt
  }
  return {available,execute}
}
