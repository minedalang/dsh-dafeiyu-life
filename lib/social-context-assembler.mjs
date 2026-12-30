import {outboundTestScope} from './outbound-test-journal.mjs'
import {randomUUID} from 'node:crypto'
import {executeChosenLifeRead} from './life-willingness.mjs'
import {projectLifeSocialInterests} from './life-system-integration.mjs'
import {normalizeRecallQueries,combineRecallContext,normalizeVisualDetailSelection} from './active-recall-contract.mjs'
import {visualAssociationMemoryText} from './memory-retriever.mjs'
/** Uniform, evidence-labeled Bilibili context construction. Does not authorize tools. */
const clean=(v,n=1100)=>String(v??'').replace(/[\u0000-\u001f\u007f]/g,' ').slice(0,n)
export function createSocialContextAssembler({requireVoluntaryReads=false,policy,memoryRetriever,getMemoryRetriever=()=>memoryRetriever,getAccountTag=()=>'',getAccountEpoch=()=>0,onVisualRecall=()=>{},onModelAssociation=()=>false,now=Date.now,getMeme=async()=>'',getPersona=()=>'',getIdentity=()=>'',getRelationship=()=>'',getPortrait=()=>'',getPrivateLifeContext=()=>'',getLifeStateContext=()=>'',getPublicInterests=()=>[],videoContext=null,logger=console}={}){
 if(!policy)throw TypeError('social policy required')
 async function message(input={}, {mode='full',requested=[]}={}){
  const simulation=Boolean(outboundTestScope(input))
  const memoryRetriever=getMemoryRetriever()
  const lazy=requireVoluntaryReads||mode==='compact',wants=k=>!lazy||requested.includes(k)
  const uid=String(input.uid||''),actor=policy.actor(uid),kind=input.kind==='dm'?'dm':'comment',query=clean([input.text,input.context,input.olderContext,...(Array.isArray(input.history)?input.history.slice(-4).map(x=>x?.text):[])].filter(Boolean).join('\n'),1600)
  const recallQueries=normalizeRecallQueries(input.recallQueries)
  const recallRequest=input.recallRequest&&typeof input.recallRequest==='object'?{...input.recallRequest,queries:recallQueries}:null
  if(actor.role==='unverified')return {ok:false,role:'unverified',memoryContext:'',memeContext:'',identityContext:'',relationshipContext:''}
  const initialScope=String(getAccountTag()||''),initialEpoch=getAccountEpoch()
  const current=()=>{try{return getAccountEpoch()===initialEpoch&&String(getAccountTag()||'')===initialScope&&policy.actor(uid).role===actor.role}catch{return false}}
  const stale=()=>({ok:false,role:'unverified',memoryContext:'',memeContext:'',identityContext:'',relationshipContext:'',portraitContext:'',privateUnderstandingContext:'',privateFamiliarity:false,availableContexts:[],loadErrors:['life-read-scope-changed']})
  const scoped=async read=>{const result=await executeChosenLifeRead({chosen:true,isCurrent:current,read});if(!result.ok)throw Error(result.reason);return result.value}
  let memoryContext='',memeContext='',identityContext='',relationshipContext='',portraitContext='',privateFamiliarity=false,privateMemoryRead=false
  const loadErrors=[];let validateRecall=null,visualReceipt=null,emptyVisual=null,observeDelivered=null,observePrompt=null,detailGuard=null,offerAssociation=null
  if(!input.privacyGuard&&wants('memory'))try{
   if(lazy&&!recallQueries.length)throw Error('memory-query-missing')
   const search=lazy?(recallRequest&&(recallRequest.time||recallRequest.intent!=='topic_recall'||recallRequest.kinds?.length)?recallRequest:recallQueries):[query] // explicit legacy full-mode compatibility
   let visualText='',visualRows=[],detailText=''
   const detail=normalizeVisualDetailSelection(recallRequest?.detail)
   if(detail===false||detail&&!Array.isArray(search))throw Error('invalid-detail-selector')
   // Only the existing model-requested memory read, never an automatic DM send
   // or a private-history search. Time/kind-specific requests retain their scope.
   if((kind==='dm'&&(actor.role==='friend'||actor.role==='owner'&&lazy)||kind==='comment'&&['owner','friend'].includes(actor.role)&&lazy)&&Array.isArray(search)&&typeof memoryRetriever?.contextualVisualRecall==='function'){
    const scope=String(getAccountTag()||''),epoch=getAccountEpoch()
    if(/^[a-f0-9]{16}$/.test(scope)){
     visualRows=await scoped(()=>memoryRetriever.contextualVisualRecall({accountTag:scope,queries:search,...(detail?{bvids:[detail.bvid],partialDetails:true}:{}),limit:2,associate:true,recentFallback:false,beforeAt:Number(input.timestampMs)||0,modelAssociation:true}))
     if(!visualRows.length){emptyVisual={scope,epoch,rows:visualRows};if(detail)detailText='所请求的历史画面细节当前无法核实。'}
     if(visualRows.length){
      validateRecall=()=>getAccountEpoch()===epoch&&String(getAccountTag()||'')===scope&&policy.actor(uid).role===actor.role&&memoryRetriever.validateContextualVisualRecall({accountTag:scope,rows:visualRows})===true
      if(!validateRecall())throw Error('visual-memory-changed')
      visualText=visualAssociationMemoryText(visualRows)
      if(detail){
       const row=visualRows.find(r=>r.bvid===detail.bvid&&r.recallRoute!=='association')
       const expanded=memoryRetriever.readPublicVisualDetail?.({accountTag:scope,row,selection:detail,isCurrent:validateRecall,beforeAt:Number(input.timestampMs)||0})
       if(expanded?.ok===true){detailGuard=expanded.validateRecall;detailText=combineRecallContext([...expanded.items.map(item=>item.summary),...(expanded.hasMore?['本次只返回部分历史采样，未展开内容仍未知。']:[])],{maxChars:500})||'当前没有可安全表达的历史画面细节。'}
       else detailText='所请求的历史画面细节当前无法核实，不代表已经补看。'
      }
      visualReceipt={accountTag:scope,rows:visualRows,deliveredText:combineRecallContext([visualText],{maxChars:1200})}
     }
    }
   }
   if(kind==='dm'&&policy.memoryScope({uid,kind})==='owner-private'){
    const reads=[],longTermGuards=[]
    for(const q of (Array.isArray(search)?search:[search])){
     const value=await scoped(()=>typeof memoryRetriever?.localContextAsync==='function'
      ?memoryRetriever.localContextAsync(q,'chat',{withReceipt:true,beforeAt:Number(input.timestampMs)||0})
      :memoryRetriever?.localContext(q,'chat')||'')
     if(value&&typeof value==='object'){
      if(value.text){if(typeof value.validateRecall!=='function'||value.validateRecall()!==true)throw Error('private-memory-changed');reads.push(value.text);longTermGuards.push(value.validateRecall)}
     }else reads.push(value||'')
    }
    memoryContext=combineRecallContext(reads,{maxChars:1200})
    if(longTermGuards.length){const prior=validateRecall;validateRecall=()=>current()&&policy.memoryScope({uid,kind})==='owner-private'&&(!prior||prior()===true)&&longTermGuards.every(guard=>guard()===true)}
   }else{
    const options={actorUid:uid,role:actor.role,withReceipt:true,beforeAt:Number(input.timestampMs)||0,excludeEventKey:input.incomingRpid&&input.bvid?`social:${uid}:${input.bvid}:${input.incomingRpid}`:'',currentBvid:input.bvid||'',...(visualRows.length?{excludeVideoBvids:visualRows.map(row=>row.bvid)}:{}),maxItems:6,maxChars:1200}
    const value=await scoped(()=>typeof memoryRetriever?.socialContextAsync==='function'
     ?memoryRetriever.socialContextAsync(search,options)
     :memoryRetriever?.socialContext(search,options)||'')
    if(value&&typeof value==='object'){
     if(typeof value.validateRecall!=='function'||value.validateRecall()!==true)throw Error('public-memory-changed')
     const prior=validateRecall
     validateRecall=()=>current()&&(!prior||prior()===true)&&value.validateRecall()===true
     memoryContext=value.text
    }else memoryContext=value||''
   }
   if(kind==='dm'&&['owner','friend'].includes(actor.role)){
    const privateContext=[],privateGuards=[]
    for(const q of (Array.isArray(search)?search:[search])){
     const value=await scoped(()=>getPrivateLifeContext({uid,role:actor.role,query:q,withReceipt:true}))
     if(value&&typeof value==='object'){
      if(value.text){if(typeof value.validateRecall!=='function'||value.validateRecall()!==true)throw Error('private-memory-changed');privateContext.push(value.text);privateGuards.push(value.validateRecall)}
     }else if(value)privateContext.push(value) // compatibility for injected context providers
    }
    const publicOnly=combineRecallContext([visualText,detailText,memoryContext],{maxChars:1200})
    memoryContext=combineRecallContext([visualText,detailText,memoryContext,...privateContext],{maxChars:1200})
    // A public-only hit does not require friend private disclosure. Keep the
    // marker host-owned, and only when private material actually entered the projection.
    privateMemoryRead=Boolean(privateContext.length&&memoryContext!==publicOnly)
    if(privateMemoryRead&&privateGuards.length){const prior=validateRecall;validateRecall=()=>current()&&(!prior||prior()===true)&&privateGuards.every(guard=>guard()===true)}
    if(validateRecall&&!validateRecall())throw Error('visual-memory-changed')
   }
   if(kind==='comment'&&['owner','friend'].includes(actor.role)){
    memoryContext=combineRecallContext([visualText,detailText,memoryContext],{maxChars:1200})
    // A public recall is a public fact read. Private topics and summaries
    // never become expression evidence, even on a model-selected recall.
   }
  }catch(e){if(validateRecall||privateMemoryRead){memoryContext='';privateMemoryRead=false;validateRecall=null;visualReceipt=null}loadErrors.push('memory');logger.warn?.('社交记忆读取失败')}
  if(!current())return stale()
  if(!input.privacyGuard&&kind==='comment'&&['owner','friend'].includes(actor.role)&&(!requireVoluntaryReads||wants('memory')))try{
   // The original UID/account/decay-scoped overview remains the source.
   // Only presence is projected; never count, topics, identity or prose.
   const overview=await scoped(()=>getPrivateLifeContext({uid,role:actor.role,query:'',publicUnderstanding:true,overviewOnly:true}))
   privateFamiliarity=typeof overview==='string'&&Boolean(overview.trim())
  }catch(e){loadErrors.push('private-understanding');logger.warn?.('私下熟悉度读取失败')}
  if(!input.privacyGuard&&wants('meme'))try{memeContext=String(await scoped(()=>getMeme({...input,role:actor.role}))||'')}catch(e){loadErrors.push('meme');logger.warn?.('梗知识读取失败')}
  if(!current())return stale()
  if(!input.privacyGuard&&policy.canViewIdentity({uid,kind}))try{identityContext=String(getIdentity(uid,kind)||'')}catch{}
  if(!input.privacyGuard&&policy.canViewRelationship({uid,kind}))try{relationshipContext=String(getRelationship(uid,kind)||'')}catch{}
  // Dedicated evidence field: do not truncate away portrait behind a long
  // user-authored identity/relationship profile. Never duplicate Life Voice.
  if(!input.privacyGuard&&wants('portrait')&&['friend','stranger'].includes(actor.role))try{portraitContext=String(getPortrait(uid,kind)||'')}catch(e){loadErrors.push('portrait');logger.warn?.('好友交流证据读取失败')}
  let lifeStateContext='';if(!input.privacyGuard&&kind==='dm')try{lifeStateContext=clean(getLifeStateContext({uid,role:actor.role,query}),780)}catch(e){logger.warn?.('私信生命状态上下文失败')}
  let publicInterestEvidence=[]
  if(!input.privacyGuard)try{publicInterestEvidence=projectLifeSocialInterests(getPublicInterests({uid,kind,role:actor.role}))}
  catch(e){loadErrors.push('public-interests');logger.warn?.('社交公开兴趣读取失败')}
  // Capabilities describe what this authenticated channel is *allowed to query*,
  // not whether today's indexed search happens to return a hit.
  const availableContexts=input.privacyGuard?[]:[
   ...(kind==='dm'?['todo','recommendation']:[]), 'memory',
   ...(['friend','stranger'].includes(actor.role)?['portrait']:[]),
   'meme', ...(kind==='comment'?['video']:[]), 'history'];
  if(!current())return stale()
  // Other optional context providers can await after the original recall check.
  // Revalidate at the actual return boundary; no stale public context is delivered.
  if(validateRecall&&detailGuard){const base=validateRecall;validateRecall=()=>base()&&detailGuard()===true}
  if(validateRecall){
   let valid=false;try{valid=validateRecall()===true}catch{}
   if(!valid){memoryContext='';privateMemoryRead=false;validateRecall=null;visualReceipt=null;loadErrors.push('memory-changed')}
   else if(visualReceipt&&visualReceipt.deliveredText&&memoryContext.startsWith(visualReceipt.deliveredText)&&visualReceipt.rows.every(row=>visualReceipt.deliveredText.includes(row.bvid))){
    const receipt=visualReceipt,guard=validateRecall
    // One model-facing offer per explicit read, only when both exact excerpts
    // survive the caller's actual prompt projection. No private context or
    // synthetic graph edges can be promoted into an association.
    const candidate=simulation?null:memoryRetriever.offerVisualAssociation?.({accountTag:receipt.accountTag,rows:receipt.rows})
    if(candidate){
     const sourceLines=candidate.excerpts.map((text,i)=>receipt.deliveredText.split('\n').find(line=>line.includes(receipt.rows[i].bvid)&&line.includes(text)))
     let issued=false
     offerAssociation=delivered=>{
      if(issued||!guard()||!Array.isArray(delivered)||!sourceLines.every(source=>source&&delivered.some(line=>typeof line==='string'&&line.includes(source))))return null
      issued=true
      const token=randomUUID(),expires=now()+300000
      let used=false
      return {publicData:{token,excerpts:candidate.excerpts,times:candidate.times},confirm:proposal=>{
       if(used)return false
       used=true
       if(proposal?.token!==token||now()>=expires||!guard())return false
       const proof=memoryRetriever.confirmPublicAssociation(candidate,proposal)
       return Boolean(proof&&guard()&&onModelAssociation({accountTag:receipt.accountTag,ids:[candidate.fromId,candidate.memoryId],proof,kind,role:actor.role,uid})===true)
      }}
     }
    }
    const observe=()=>{if(guard()&&receipt.rows.every(r=>r.coverage!=='partial-sample'))onVisualRecall({accountTag:receipt.accountTag,rows:receipt.rows,kind,role:actor.role})}
    if(simulation){offerAssociation=null}
    else if(input.deferRecallObservation){
     observePrompt=text=>{if(receipt.deliveredText.split('\n').every(line=>String(text||'').includes(line)))observe()}
     observeDelivered=items=>observePrompt(items.filter(x=>x.kind==='public-safe').map(x=>x.summary).join('\n'))
    }else try{observe()}catch{}
   }
  }
  if(emptyVisual&&!loadErrors.length&&!input.privacyGuard){
   const observe=()=>{if(getAccountEpoch()===emptyVisual.epoch&&String(getAccountTag()||'')===emptyVisual.scope&&policy.actor(uid).role===actor.role)onVisualRecall({accountTag:emptyVisual.scope,rows:emptyVisual.rows,kind,role:actor.role})}
   if(!simulation){if(input.deferRecallObservation){observeDelivered=observe;observePrompt=observe}else try{observe()}catch{}}
  }
  if(!current())return stale()
  return {ok:true,...(input.deferRecallObservation&&kind==='comment'?{publicRecallLines:memoryContext.split('\n').map(line=>clean(line,260)).filter(Boolean).slice(0,5)}:{}),...(observeDelivered?{observeDelivered}:{}),...(observePrompt?{observePrompt}:{}),...(offerAssociation?{offerAssociation}:{}),role:actor.role,lifeStateContext,publicInterestEvidence,memoryContext:clean(memoryContext,1400),...(privateMemoryRead?{privateMemoryRead:true}:{}),privateUnderstandingContext:'',privateFamiliarity,memeContext:clean(memeContext,1500),identityContext:clean(identityContext,900),relationshipContext:clean(relationshipContext,400),portraitContext:clean(portraitContext,800),availableContexts,loadErrors,query,...(validateRecall?{validateRecall,publicVideoBvids:(visualReceipt?.rows||[]).filter(row=>visualReceipt.deliveredText.includes(row.bvid)&&memoryContext.includes(row.bvid)).map(row=>row.bvid)}:{})}
 }
 const batch=(items,options={})=>Promise.all((items||[]).map((item,i)=>message(item,{
  ...options,requested:options.requestedByIndex?.[i]||options.requested||[]
 })))
 async function comment(row={}){
  const uid=String(row.uid||''),actor=policy.actor(uid)
  if(actor.role==='unverified')return {ok:false,reason:'unknown-sender'}
  const scope=String(getAccountTag()||''),epoch=getAccountEpoch(),current=()=>{try{return getAccountEpoch()===epoch&&String(getAccountTag()||'')===scope&&policy.actor(uid).role===actor.role}catch{return false}}
  let video={usable:false,text:'',counts:{}}
  try{video=await videoContext?.forReply(row.bvid,{aid:row.aid,root:row.contextRoot||row.locationRoot||row.root,rpid:row.rpid,targetId:row.targetId,
   unresolvedNested:row.unresolvedNested===true,topLevel:row.topLevel===true,text:row.text,context:row.context,kind:row.kind,includeHot:true})||video}
  catch(e){logger.warn?.('可信评论视频上下文读取失败')}
  if(!current())return {ok:false,reason:'life-read-scope-changed'}
  const privacyGuard=row.privacyGuard===true
  const enriched=clean([row.context,video.text].filter(Boolean).join('\n'),7500)
  const ctx=await message({kind:'comment',uid,text:row.text,privacyGuard,context:enriched,bvid:row.bvid,incomingRpid:row.rpid,memeSourceText:row.context},{mode:'compact'})
  if(!ctx.ok||!current())return {ok:false,reason:'life-read-scope-changed'}
  const persona=String(getPersona([privacyGuard?{kind:'comment',text:row.text}:{kind:'comment',uid,text:row.text,context:enriched}])||'').slice(0,3000)
  if(!current())return {ok:false,reason:'life-read-scope-changed'}
  return {...ctx,video,persona,privacyGuard,context:enriched,diagnostics:{video:video.usable===true,hot:video.counts?.hotProvided||0,thread:video.counts?.thread||0,memory:!!ctx.memoryContext,meme:!!ctx.memeContext}}
 }
 async function ownerDm({uid,text,history=[]}={}){
  if(policy.actor(uid).role!=='owner')return {ok:false,reason:'not-owner'}
  const scope=String(getAccountTag()||''),epoch=getAccountEpoch(),current=()=>{try{return getAccountEpoch()===epoch&&String(getAccountTag()||'')===scope&&policy.actor(uid).role==='owner'}catch{return false}}
  const ctx=await message({uid,kind:'dm',text,history},{mode:'compact'})
  if(!ctx.ok)return ctx
  if(!current())return {ok:false,reason:'life-read-scope-changed'}
  const persona=String(getPersona([{kind:'dm',uid,text}])||'').slice(0,1500)
  if(!current())return {ok:false,reason:'life-read-scope-changed'}
  return {...ctx,persona}
 }
 return {message,batch,comment,ownerDm}
}
