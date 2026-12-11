/**
 * Accepted-task completion followups. A verified inbound message is provenance,
 * never authorization to change channels. Completion is evidence, not a demand
 * to contact someone. Legacy owner-todo-followups.json is preserved in place.
 */
import {createAutomaticSessionScope,autonomousLifeSessionIntegration} from './session-integration-policy.mjs'
import {isSessionPauseBeforeSend} from './message-burst.mjs'
import {naturalFollowupText} from './life-experience-continuity.mjs'
import {todoParentId} from './todo-lineage.mjs'
import {resolveTodoFollowupContext,anchorTodoFollowupText} from './todo-followup-context.mjs'
import {verifyLifeOutbound} from './verified-life-facts.mjs'
import {existsSync,mkdirSync,openSync,closeSync,unlinkSync} from 'node:fs'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {readLifeFollowupLedger as read,writeLifeFollowupLedger as save} from './life-plan-store.mjs'
const DAY=86400000
const BV=/^BV[0-9A-Za-z]{10}$/,UID=/^[1-9]\d{0,18}$/
const clean=(v,n=100)=>String(v??'').replace(/[\u0000-\u001f\u007f<>]/g,' ').replace(/\s+/g,' ').trim().slice(0,n)
const validId=v=>Number.isSafeInteger(Number(v))&&Number(v)>0?Number(v):0
const limit=(v,min,max,defaultValue)=>Number.isSafeInteger(Number(v))?Math.max(min,Math.min(max,Number(v))):defaultValue
export const followupLimits=cfg=>({
  cooldownMinutes:limit(cfg.ownerTodoFollowupCooldownMinutes,0,10080,60),
  dailyLimit:limit(cfg.ownerTodoFollowupDailyLimit,1,1000,12),
  minIntervalMinutes:limit(cfg.ownerTodoFollowupMinIntervalMinutes,0,1440,5),
  quietEnabled:cfg.ownerTodoFollowupQuietEnabled!==false,
  quietStart:limit(cfg.ownerTodoFollowupQuietStartHour,0,23,22),
  quietEnd:limit(cfg.ownerTodoFollowupQuietEndHour,0,23,9)
})
const quietHour=(hour,start,end)=>start===end?false:start<end?hour>=start&&hour<end:hour>=start||hour<end
const nextQuietEnd=(at,end)=>{const d=new Date(at);d.setHours(end,0,0,0);if(d.getTime()<=at)d.setDate(d.getDate()+1);return d.getTime()}
const parentId=todoParentId
const TERMINAL=new Set(['done','dismissed'])

const ownerTask=task=>String(task?.origin?.kind||'').startsWith('owner-')||String(task?.sourceKey||'').startsWith('owner-ai-watch:')
function recipients(task){
  const out=[]
  const add=(src,channel,owner)=>{
    const uid=String(src?.uid||''),messageId=clean(src?.messageId,150)
    if(!UID.test(uid)||!messageId||!['dm','comment'].includes(channel))return
    if(!owner&&!['bilibili-comment','bilibili-dm'].includes(String(src?.kind||'')))return
    if((src.kind==='bilibili-comment')!==(channel==='comment')&&!owner)return
    const row={uid,channel,social:!owner,originalMessageId:messageId,
      commentBvid:channel==='comment'&&BV.test(String(src.commentBvid||''))?String(src.commentBvid):'',
      commentRpid:channel==='comment'?validId(src.commentRpid):0,
      commentRoot:channel==='comment'?validId(src.commentRoot):0}
    if(channel==='comment'&&(!row.commentBvid||!row.commentRpid))return
    if(!out.some(x=>x.uid===uid&&x.channel===channel&&x.originalMessageId===messageId))out.push(row)
  }
  const source=task?.origin||{},owner=ownerTask(task)
  add(source,source.kind==='bilibili-comment'?'comment':'dm',owner)
  for(const s of (Array.isArray(task?.recommendationSources)?task.recommendationSources:[]).slice(0,30)){
    const kind=s.channel==='comment'?'bilibili-comment':'bilibili-dm'
    add({...s,kind},s.channel==='comment'?'comment':'dm',false)
  }
  return out
}
/**
 * Automatic chooseReply adopts the ordinary Planner's one Life choice; explicit
 * manual review uses the existing LifeWillingness approval. Expression generation
 * is not a second willingness vote and cannot confer contact rights.
 * canContact validates permissions before send; verifyComment checks live B站 UID and rpid.
 */
export function createOwnerTodoFollowup({dataDir,getConfig,send,getSessionIntegration=autonomousLifeSessionIntegration,runAutomatic,releaseDecision=()=>{},canContact=()=>true,verifyComment=()=>false,chooseReply=()=>({decision:'defer'}),onSent=async()=>{},getTodos=()=>[],getVerifiedFacts=()=>[],now=Date.now,logger={},hourOf=t=>new Date(t).getHours()}={}){
  if(!dataDir||typeof getConfig!=='function'||typeof send!=='function')throw TypeError('followup dependencies missing')
  let busy=false,lastCheck={at:0,reason:'尚未检查'}
  const allTasks=()=>{try{return getTodos()||[]}catch{return []}}
  // An existing uncertain or sent sibling MUST prevent an automatic aggregate resend.
  const mergeGroup=(d,root,selected,groupTasks,at)=>{
    const related=d.items.filter(x=>groupTasks.some(t=>String(t.id)===String(x.taskId)))
    const done=groupTasks.filter(x=>x.status==='done')
    let added=0
    for(const target of selected){
      // Never combine a parent whose children disagree on the real original requester.
      if(!groupTasks.every(t=>recipients(t).some(x=>x.uid===target.uid&&x.channel===target.channel&&x.originalMessageId===target.originalMessageId)))continue
      const owned=related.filter(x=>x.uid===target.uid&&(x.channel||'dm')===target.channel&&(!x.originalMessageId||x.originalMessageId===target.originalMessageId))
      if(owned.some(x=>['sent','sending','uncertain'].includes(x.status))){
        for(const x of owned.filter(x=>x.status==='pending')){x.status='blocked';x.reason='同源子任务已有已发或结果不确定记录，禁止自动补发'}
        continue
      }
      const key='group:'+root+':'+target.channel+':'+target.uid+':'+target.originalMessageId
      let row=d.items.find(x=>x.key===key)||owned.find(x=>x.status==='pending')
      if(!row){row={...target,key,taskId:String(done[0]?.id||root),type:'watch_video',
        at,status:'pending',reason:'',attempts:0,nextAt:0};d.items.push(row);added++}
      row.key=key;row.originalMessageId=target.originalMessageId;row.groupRoot=root;row.groupTotal=groupTasks.length;row.groupDone=done.length
      row.groupDismissed=groupTasks.length-done.length
      row.groupTitles=done.slice(0,3).map(x=>clean(x.resultSummary||x.title||x.bvid,46)).join('、')
      row.topic=clean(groupTasks[0]?.topic||'',60)
      row.bvid='';row.title=clean('已汇总 '+done.length+' 项相关视频资料',70)
      for(const old of owned){if(old!==row&&old.status==='pending'){old.status='merged';old.reason='已合并到原始请求的一条回访'}}
    }
    return added
  }
  const consolidate=(d,at)=>{
    const tasks=allTasks(), roots=new Set(tasks.map(parentId).filter(Boolean))
    let changed=false
    for(const root of roots){
      const children=tasks.filter(x=>parentId(x)===root)
      if(!children.length||!children.every(x=>TERMINAL.has(x.status)))continue
      const existing=d.items.filter(x=>children.some(t=>String(t.id)===String(x.taskId)))
      if(!existing.some(x=>x.status==='pending'))continue
      const recipientsFromChildren=children.flatMap(recipients)
      const targets=[...new Map(recipientsFromChildren.map(x=>[x.uid+':'+x.channel+':'+x.originalMessageId,x])).values()]
      mergeGroup(d,root,targets,children,at);changed=true
    }
    return changed
  }
  const note=(rows,at,reason,next=0)=>{
    for(const r of rows){r.lastCheckAt=at;r.lastCheckReason=reason;if(reason)r.reason=reason;if(next>at)r.nextEligibleAt=next;else delete r.nextEligibleAt}
  }

  // Independent budgets retain the existing three-attempt cap per category,
  // six-hour delay and seven-day lifetime. Legacy unclassified attempts reserve
  // both budgets conservatively, but never become evidence of voluntary refusal.
  const exhausted=(row,voluntary)=>{
    const technical=Number(row.technicalAttempts)||0,deferrals=Number(row.voluntaryDeferrals)||0
    const legacy=Math.max(0,(Number(row.attempts)||0)-technical-deferrals)
    return (voluntary?deferrals:technical)+legacy>2
  }
  const waitFor=(row,at,{voluntary=false,debug=false,reason='',count=false}={})=>{
    if(count&&!debug){
      row.attempts=(Number(row.attempts)||0)+1
      const key=voluntary?'voluntaryDeferrals':'technicalAttempts'
      row[key]=(Number(row[key])||0)+1
      if(exhausted(row,voluntary)){delete row.technicalRecovery;return}
    }
    const retryAt=debug?Math.max(Number(row.nextAt)||0,at+6*3600_000):at+6*3600_000
    if(voluntary){delete row.technicalRecovery;row.nextAtVoluntary=true}
    else{row.technicalRecovery={retryAt,reason:clean(reason,120)};row.nextAtVoluntary=false}
    row.nextAt=retryAt
  }
  const queue=(task,result)=>{
    const cfg=getConfig()||{}
    if(cfg.ownerTodoCompletionFollowupEnabled!==true&&cfg.socialTodoCompletionFollowupEnabled!==true)return {queued:false,reason:'not-opted-in'}
    if(!task||!['watch_video','search_videos'].includes(task.type)||result?.ok!==true||!String(task.id||''))return {queued:false,reason:'not-a-verified-completion'}
    if(task.type==='watch_video'&&!BV.test(String(task.bvid||'')))return {queued:false,reason:'invalid-bv'}
    // An owner's search is intermediate. Only the linked inspected BV gets a callback.
    if(task.type==='search_videos'&&(ownerTask(task)||allTasks().some(x=>parentId(x)===String(task.id))))return {queued:false,reason:'intermediate-search'}
    if(task.type==='watch_video'&&parentId(task)){
      const topic=clean(task.topic,60).replace(/\s+/g,'').replace(/(?:歌曲|视频|合集|现场|演唱会|的歌|音乐)+$/g,'')
      const title=clean(result?.data?.info?.title||task.bvid,70)
      if(topic.length>=2&&!title.includes(topic))return {queued:false,reason:'video-topic-not-verified'}
    }
    const d=read(dataDir),selected=recipients(task)
    const root=parentId(task),siblings=root?allTasks().filter(x=>parentId(x)===root):[]
    if(root&&siblings.length){
      // Keep one pending aggregate so a final dismissed child also permits completion.
      // Sending is separately blocked until every sibling reaches a terminal state.
      const targets=[...new Map(siblings.flatMap(recipients).map(x=>[x.uid+':'+x.channel+':'+x.originalMessageId,x])).values()]
        .filter(x=>x.social?cfg.socialTodoCompletionFollowupEnabled===true:cfg.ownerTodoCompletionFollowupEnabled===true)
      const added=mergeGroup(d,root,targets,siblings,now())
      save(dataDir,d)
      return {queued:added>0,added,reason:added?'':'group-already-queued'}
    }
    let added=0
    for(const target of selected){
      if(target.social?cfg.socialTodoCompletionFollowupEnabled!==true:cfg.ownerTodoCompletionFollowupEnabled!==true)continue
      const taskId=String(task.id),key=taskId+':'+target.channel+':'+target.uid+':'+target.originalMessageId
      if(d.items.some(x=>x.key===key||(x.taskId===taskId&&x.uid===target.uid&&String(x.channel||'dm')===target.channel)))continue
      d.items.push({...target,key,taskId,type:task.type,bvid:BV.test(String(task.bvid||''))?task.bvid:'',
        title:clean(result?.data?.info?.title||task.title||task.bvid||task.topic,70),topic:clean(task.topic,60),
        at:now(),status:'pending',reason:'',attempts:0,nextAt:0});added++
    }
    if(added)save(dataDir,d)
    return {queued:added>0,added,reason:added?'':'no-authorized-target'}
  }
  const checked=(at,reason)=>{lastCheck={at,reason};return {ok:true,skipped:reason}}
  // Debug bypasses only the fish's own nextAt postponement. Never bypass send safety.
  const automatic=createAutomaticSessionScope(getSessionIntegration)
  const scanReady=(d,{at,bounds,debug=false,targetKey=''})=>{
    // Conservative migration: never retry interrupted sends or guess the origin of old records.
    for(const r of d.items){
      if(r.status==='sending'){r.status='uncertain';r.reason='上次发送中断，禁止自动重试'}
      if(r.status==='pending'&&at-Number(r.at)>7*DAY){r.status='expired';r.reason='超过7天，不再发送'}
    }
    consolidate(d,at)
    const history=(d.sentHistory||[]).filter(x=>Number(x.at)>at-DAY&&Number(x.at)<=at)
    const pending=d.items.filter(x=>x.status==='pending'&&at>=Number(x.at)&&at-Number(x.at)<=7*DAY&&(!targetKey||x.key===targetKey))
    if(!pending.length)return {reason:targetKey?'所选回访不是可处理的 pending 记录':'empty',possible:[]}
    if(history.length>=bounds.dailyLimit){note(pending,at,'全局24小时回访额度已用完',Math.min(...history.map(x=>Number(x.at)))+DAY);return {reason:'全局24小时回访额度已用完',possible:[]}}
    const last=history.length?Math.max(...history.map(x=>Number(x.at))):Number(d.lastSentAt)||0
    if(last&&bounds.minIntervalMinutes>0&&at-last<bounds.minIntervalMinutes*60_000){
      const reason='两次回访最小间隔未结束';note(pending,at,reason,last+bounds.minIntervalMinutes*60_000);return {reason,possible:[]}
    }
    const cooldown=bounds.cooldownMinutes*60_000
    const possible=pending.filter(x=>{
      if(x.groupRoot){
        const siblings=allTasks().filter(t=>parentId(t)===x.groupRoot)
        if(!siblings.length||!siblings.every(t=>TERMINAL.has(t.status))){note([x],at,'等待同一原请求的其他子待办结束');return false}
        if(!siblings.some(t=>t.status==='done')){x.status='skipped';note([x],at,'所有子待办均未完成，保持沉默');return false}
        if(!siblings.every(t=>recipients(t).some(v=>v.uid===x.uid&&v.channel===x.channel&&v.originalMessageId===x.originalMessageId))){x.status='blocked';note([x],at,'父子任务来源不一致，禁止汇总回访');return false}
      }
      const lastForUid=history.filter(h=>h.uid===x.uid).map(h=>Number(h.at)).sort((a,b)=>b-a)[0]||0
      if(cooldown&&lastForUid&&at-lastForUid<cooldown){note([x],at,'同一人回访冷却中',lastForUid+cooldown);return false}
      const retryAt=x.technicalRecovery?.retryAt||x.nextAt
      if(!debug&&retryAt&&at<retryAt){
        const wait=x.nextAtVoluntary===true?'鱼鱼选择延期，等待下次考虑':'等待下次回访检查（不代表自主延期）'
        note([x],at,wait,retryAt);return false
      }
      return true
    })
    if(!possible.length)return {possible:[],reason:pending.every(x=>x.lastCheckReason==='同一人回访冷却中')?'同一人回访冷却中':pending.some(x=>x.lastCheckReason?.includes('子待办'))?'等待同一原请求的其他子待办结束':pending.every(x=>x.lastCheckReason==='鱼鱼选择延期，等待下次考虑')?'鱼鱼选择延期，等待下次考虑':'等待下次回访检查（不代表自主延期）'}
    return {possible}
  }
  // Read-only candidate projection for the shared Life decision. No write,
  // model call, send, retry count or lastCheck change merely for considering.
  // No private topic, contact ID or message text crosses into an aggregate.
  const candidateId=(cfg,r,context)=>createHash('sha256').update(JSON.stringify([cfg.accountTag,cfg.accountEpoch,r.key||r.taskId,r.uid,r.channel||'dm',r.social===true,r.commentBvid||'',r.commentRpid||0,r.commentRoot||0,context])).digest('hex')
  const listCandidates=()=>{
    const generation=automatic.capture(),cfg=getConfig()||{},at=now()
    if(!automatic.isCurrent(generation)||busy||existsSync(join(dataDir,'owner-todo-followup.lock'))||cfg.masterEnabled!==true||
      (cfg.ownerTodoCompletionFollowupEnabled!==true&&cfg.socialTodoCompletionFollowupEnabled!==true))return []
    const bounds=followupLimits(cfg)
    if(bounds.quietEnabled&&quietHour(hourOf(at),bounds.quietStart,bounds.quietEnd))return []
    const {possible}=scanReady(read(dataDir),{at,bounds})
    return possible.filter(r=>(r.social===true?cfg.socialTodoCompletionFollowupEnabled===true:
      cfg.ownerTodoCompletionFollowupEnabled===true&&String(r.uid)===String(cfg.dmOwnerUid||''))&&
      UID.test(String(r.uid||''))).flatMap(r=>{
      const context=resolveTodoFollowupContext(r,allTasks())
      return context.ok?[{id:candidateId(cfg,r,context),social:r.social===true,channel:r.channel||'dm'}]:[]
    })
  }
  const tick=async(options={})=>{
    const generation=automatic.capture()
    if(!automatic.isCurrent(generation))return {ok:true,skipped:'session-integration-paused'}
    const run=runAutomatic||automatic.run
    try{return await run(generation,()=>tickScoped(options,generation))}
    catch(e){if(e?.code==='session-integration-paused')return {ok:true,skipped:e.code};throw e}
  }
  const tickScoped=async({debug=false,key='',candidateId:requestedCandidate='',plannerSelected=false,plannerReason='',isCurrent:plannerCurrent}={},generation)=>{
    const currentMode=()=>automatic.isCurrent(generation)
    const externalCurrent=()=>{try{return typeof plannerCurrent!=='function'||plannerCurrent()===true}catch{return false}}
    let proof,sendStarted=false
    const paused=()=>{if(proof&&!sendStarted){releaseDecision(proof);proof=null}return {ok:true,skipped:'session-integration-paused'}}
    if(debug&&(!['string','undefined'].includes(typeof key)||String(key||'').length>350))return {ok:false,error:'调试回访标识无效'}
    const targetKey=debug?String(key||''):''
    if(plannerSelected===true&&(!/^[a-f0-9]{64}$/.test(String(requestedCandidate||''))||debug||targetKey))
      return checked(now(),'shared-life-selection-invalid')
    if(busy)return {ok:true,skipped:'busy'}
    const cfg=getConfig()||{},at=now()
    // Capture the original account/owner before any asynchronous choice. A
    // successful receipt may still settle the old ledger after a switch.
    const currentIdentity=()=>{try{const latest=getConfig()||{};return latest.accountTag===cfg.accountTag&&latest.accountEpoch===cfg.accountEpoch&&String(latest.dmOwnerUid||'')===String(cfg.dmOwnerUid||'')}catch{return false}}
    const currentScope=()=>{try{return currentMode()&&externalCurrent()&&currentIdentity()&&(getConfig()||{}).masterEnabled===true}catch{return false}}
    const stale=()=>currentMode()?checked(at,'life-read-scope-changed'):paused()
    if(cfg.masterEnabled!==true)return checked(at,'disabled')
    if(cfg.ownerTodoCompletionFollowupEnabled!==true&&cfg.socialTodoCompletionFollowupEnabled!==true)return checked(at,'disabled')
    const bounds=followupLimits(cfg)
    if(bounds.quietEnabled&&quietHour(hourOf(at),bounds.quietStart,bounds.quietEnd)){
      // Persist the reason for rows already pending even when the timer is quiet.
      const d=read(dataDir);note(d.items.filter(x=>x.status==='pending'),at,'静默时段，等待可发送时间',nextQuietEnd(at,bounds.quietEnd));save(dataDir,d)
      return checked(at,'quiet-hours')
    }
    busy=true;const lockFile=join(dataDir,'owner-todo-followup.lock');let fd
    try{mkdirSync(dataDir,{recursive:true});fd=openSync(lockFile,'wx',0o600)}
    catch(e){busy=false;if(e?.code==='EEXIST')return checked(at,'发送锁占用，需要人工核查');throw e}
    try{
      const d=read(dataDir)
      const {possible,reason}=scanReady(d,{at,bounds,debug,targetKey})
      if(!possible.length){save(dataDir,d);return checked(at,reason)}
      // The ordinary Life Planner selects an opaque candidate. Re-resolve
      // the exact evidence inside the existing lock; never substitute another row.
      const r=requestedCandidate?possible.find(row=>{
        const context=resolveTodoFollowupContext(row,allTasks())
        return context.ok&&candidateId(cfg,row,context)===requestedCandidate
      }):possible[0]
      if(!r)return checked(at,'life-read-scope-changed')
      if(!currentScope())return stale()
      note([r],at,debug?'DEBUG：忽略鱼鱼先前的延期时间，重新考虑':plannerSelected?'Life 统一自主选择已选中回访，准备核验原事务':'手动检查自主意愿及发送权限')
      save(dataDir,d)
      const social=r.social===true,originChannel=r.channel||'dm'
      if(social?cfg.socialTodoCompletionFollowupEnabled!==true:cfg.ownerTodoCompletionFollowupEnabled!==true){save(dataDir,d);return checked(at,'该类回访尚未授权')}
      if(!UID.test(String(r.uid||''))){r.status='blocked';r.reason='来源UID缺失';save(dataDir,d);return checked(at,'来源身份无效')}
      if(!social&&String(r.uid)!==String(cfg.dmOwnerUid||'')){save(dataDir,d);return checked(at,'empty')}
      // The relationship hint affects willingness only, not contact authorization.
      let channel=originChannel
      const requestContext=resolveTodoFollowupContext(r,allTasks())
      // A group total without a named original request is not an intelligible
      // follow-up. Never allow a model to invent which TODO it was about.
      if(!requestContext.ok){
        r.lastCheckAt=at;r.lastCheckReason=requestContext.reason;r.reason=requestContext.reason
        waitFor(r,at,{reason:requestContext.reason});save(dataDir,d)
        return {...checked(at,requestContext.reason),taskId:r.taskId||'',groupRoot:r.groupRoot||''}
      }
      let decision={decision:'defer',modelInvoked:false,diagnosticReason:'自主回访模型尚未给出决定'}
      if(typeof chooseReply==='function')try{decision=await chooseReply({uid:r.uid,channel:originChannel,social,
        title:r.title,topic:r.topic,type:r.type,at:r.at,attempts:r.attempts||0,
        taskId:r.taskId||'',originalMessageId:r.originalMessageId||'',
        bvid:r.bvid||'',groupRoot:r.groupRoot||'',groupTotal:r.groupTotal||0,groupDone:r.groupDone||0,
        groupDismissed:r.groupDismissed||0,requestContext,isCurrent:currentScope,plannerSelected:plannerSelected===true,
        plannerReason:clean(plannerReason,120),candidateId:requestedCandidate})||decision}catch(e){
        if(!currentScope())return stale()
        logger.warn?.('回访意愿暂不可用：调用失败')
        decision={decision:'defer',modelInvoked:false,diagnosticReason:'调用回访意愿失败'}
      }
      proof=decision?.lifeWillingnessProof
      if(!currentScope())return stale()
      // Keep the original live evidence and original request context until
      // dispatch, not just until the expression model returns.
      const sourceFields=['uid','channel','social','taskId','type','bvid','title','topic','originalMessageId','commentBvid','commentRpid','commentRoot','groupRoot','groupDone','groupTotal','groupDismissed']
      const sameSource=row=>!!row&&sourceFields.every(k=>row[k]===r[k])
      const evidenceCurrent=()=>{try{const live=read(dataDir).items.find(x=>(x.key||x.taskId)===(r.key||r.taskId));return currentScope()&&sameSource(live)&&['pending','sending'].includes(live.status)&&
        JSON.stringify(resolveTodoFollowupContext(r,allTasks()))===JSON.stringify(requestContext)&&
        (!decision?.validateEvidence||decision.validateEvidence()===true)}catch{return false}}
      if(!evidenceCurrent())return checked(at,'life-read-scope-changed')
      if(!decision||!['reply','defer','skip'].includes(decision.decision)){
        decision={decision:'defer',modelInvoked:false,diagnosticReason:'回访模型决定无效，未进入发送流程'}
      }
      r.lastDecision=decision.decision;r.lastDecisionAt=at
      r.lastDecisionMode=plannerSelected?'shared-planner':debug?'debug':'manual';r.lastModelInvoked=decision.modelInvoked!==false
      // Only an explicit, validated Life decision attests voluntary deferral.
      // Missing provenance (including old adapters) must not imply refusal.
      r.lastDecisionVoluntary=decision.voluntary===true&&['skip','defer'].includes(decision.decision)
      r.lastDecisionReason=clean(decision.diagnosticReason||'',120)
      const decisionTrace={debug,targetKey:r.key||'',decision:r.lastDecision,modelInvoked:r.lastModelInvoked,
        taskId:r.taskId||'',groupRoot:r.groupRoot||'',voluntary:r.lastDecisionVoluntary}
      // The model chooses the words as well as the decision. No templated report
      // is sent when it provides no grounded expression.
      const candidate=naturalFollowupText(decision.text)
      const anchored=candidate?anchorTodoFollowupText(candidate,requestContext):{ok:false,reason:'回访正文为空'}
      const replyText=anchored.ok?naturalFollowupText(anchored.text):''
      if(decision.decision==='reply'&&!replyText&&anchored.reason){
        r.lastDecisionReason=clean(anchored.reason,120)
      }
      if(decision.decision==='reply'&&!replyText){
        waitFor(r,at,{debug,count:true,reason:r.lastDecisionReason||'自然表达证据不足'})
        if(!debug&&exhausted(r,false)){r.status='skipped';r.reason='未获得有依据的自然表达，已达到技术恢复次数上限';delete r.technicalRecovery}
        else r.reason='尚未形成有依据的自然表达，稍后再考虑'
        r.lastDecision='reply-without-grounded-text';r.nextAtVoluntary=false
        note([r],at,r.reason,r.nextAt);save(dataDir,d);return {...checked(at,'自然表达证据不足'),...decisionTrace,decision:r.lastDecision,nextEligibleAt:r.nextAt}
      }
      if(decision.decision==='skip'){
        r.status='skipped';r.reason=r.lastDecisionVoluntary?'鱼鱼自主决定这次不主动回访':'停止本次自动回访（无已核验自主拒绝）';note([r],at,r.reason);save(dataDir,d);return {...checked(at,r.lastDecisionVoluntary?'鱼鱼决定保持沉默':r.reason),...decisionTrace}
      }
      if(decision.decision==='defer'){
        if(decision.competitionDeferred===true&&!r.lastDecisionVoluntary){
          // Another Life opportunity won the shared decision. Neither retry budget is spent.
          r.lastDecisionReason='共享 Life 考虑本轮未选择回访';r.nextAt=at+6*3600_000
          delete r.technicalRecovery;r.nextAtVoluntary=false
          note([r],at,r.lastDecisionReason,r.nextAt);save(dataDir,d);return {...checked(at,'life-opportunity-deferred'),...decisionTrace,nextEligibleAt:r.nextAt}
        }
        // Repeated operator debug clicks must not count as scheduled refusals
        // or silently move a pending request to terminal 'skipped'.
        waitFor(r,at,{debug,count:true,voluntary:r.lastDecisionVoluntary,reason:r.lastDecisionReason})
        if(!debug&&exhausted(r,r.lastDecisionVoluntary)){r.status='skipped';r.reason=r.lastDecisionVoluntary?'已达到自主延期次数上限，停止自动回访':'已达到技术恢复次数上限，停止自动回访';delete r.technicalRecovery}
        else{
          r.reason=r.lastDecisionReason||(r.lastDecisionVoluntary?'鱼鱼选择稍后再考虑':'回访暂未形成有效表达或意愿')}
        note([r],at,r.reason,r.nextAt)
        save(dataDir,d);return {...checked(at,r.status==='skipped'?r.reason:r.lastDecisionVoluntary?'鱼鱼选择延期':'回访暂不可用或等待调度'),...decisionTrace,nextEligibleAt:r.nextAt,diagnosticReason:r.lastDecisionReason}
      }
      // An incoming DM NEVER moves to a public comment. Comment -> DM only if the
      // verified relationship is familiar AND a separate DM grant exists.
      if(originChannel==='comment'&&decision.channel==='dm'&&decision.familiar===true){
        const grant=await canContact({...r,channel:'dm',crossChannel:true})
        if(!currentScope())return stale()
        if(grant!==false&&grant?.blocked!==true)channel='dm'
      }
      const permission=await canContact({...r,channel,crossChannel:channel!==originChannel})
      if(!currentScope())return stale()
      if(permission===false||permission?.blocked===true){
        if(channel!=='origin'&&channel!==originChannel){channel=originChannel}
        else{r.status='blocked';r.reason=clean(permission?.reason||'当前渠道或用户未授权',90);save(dataDir,d);return checked(at,'opted-out')}
      }
      const permitted=await canContact({...r,channel,crossChannel:channel!==originChannel})
      if(!currentScope())return stale()
      if(permitted===false||permitted?.blocked===true){r.status='blocked';r.reason=clean(permitted?.reason||'原渠道未授权',90);save(dataDir,d);return checked(at,'原渠道不可用')}
      if(channel==='comment'){
        if(!BV.test(String(r.commentBvid||''))||!validId(r.commentRpid)){
          r.status='blocked';r.reason='缺少原评论的BV或评论ID，禁止猜测目标';save(dataDir,d);return checked(at,'原评论定位缺失')
        }
        const verified=await verifyComment({uid:r.uid,bvid:r.commentBvid,rpid:r.commentRpid,root:r.commentRoot||r.commentRpid})
        if(!currentScope())return stale()
        if(verified!==true){
          r.status='blocked';r.reason='B站未能确认原评论和作者相符，禁止发表';save(dataDir,d);return checked(at,'原评论核验失败')
        }
      }
      const checkedFacts=verifyLifeOutbound(replyText,{channel,uid:r.uid,
        events:getVerifiedFacts({uid:r.uid,channel,taskId:r.taskId,groupRoot:r.groupRoot||''}),at});
      if(!checkedFacts.ok){r.reason='外发事实证据不足：'+clean(checkedFacts.reason,90);
        r.lastCheckAt=at;r.lastCheckReason=r.reason;waitFor(r,at,{reason:r.reason});save(dataDir,d)
        return {...checked(at,r.reason),...decisionTrace,diagnosticReason:r.reason}}
      // Re-read after asynchronous steps: the task may have been edited / disabled.
      const current=read(dataDir),claim=current.items.find(x=>(x.key||x.taskId)===(r.key||r.taskId))
      if(!claim||claim.status!=='pending')return checked(at,'回访已经被处理')
      const latest=getConfig()||{}
      if(latest.masterEnabled!==true||(social?latest.socialTodoCompletionFollowupEnabled!==true:latest.ownerTodoCompletionFollowupEnabled!==true))return checked(at,'发送前权限已撤销')
      const decisionFields=['lastDecision','lastDecisionAt','lastDecisionMode','lastModelInvoked','lastDecisionReason','lastDecisionVoluntary']
      const priorDecision=Object.fromEntries(decisionFields.map(k=>[k,claim[k]]))
      claim.lastDecision=r.lastDecision;claim.lastDecisionAt=r.lastDecisionAt;claim.lastDecisionMode=r.lastDecisionMode
      claim.lastModelInvoked=r.lastModelInvoked;claim.lastDecisionReason=r.lastDecisionReason;claim.lastDecisionVoluntary=r.lastDecisionVoluntary
      claim.lastCheckAt=at;claim.lastCheckReason=debug?'DEBUG：鱼鱼决定回访，准备真实发送':'鱼鱼决定回访，准备真实发送'
      if(!currentScope())return stale()
      if(!evidenceCurrent())return checked(at,'life-read-scope-changed')
      claim.status='sending';claim.startedAt=at;claim.selectedChannel=channel;save(dataDir,current)
      let receipt
      try{sendStarted=true;receipt=await send({uid:r.uid,channel,text:replyText,eventId:r.key||r.taskId,taskId:r.taskId,
        bvid:r.bvid,title:r.title,commentBvid:r.commentBvid,commentRpid:r.commentRpid,commentRoot:r.commentRoot,social,lifeWillingnessProof:decision.lifeWillingnessProof,isCurrent:evidenceCurrent})}
      catch(e){logger.warn?.('回访发送回执不确定：'+clean(e?.message||e,90));receipt={ok:false}}
      const after=read(dataDir),actual=after.items.find(x=>(x.key||x.taskId)===(r.key||r.taskId))
      if(!actual||actual.status!=='sending')return {ok:false,status:'uncertain'}
      // Only an explicit trusted local refusal may undo the sending claim.
      if(isSessionPauseBeforeSend(receipt)&&!receipt.sentRpid&&receipt.attempted!==true&&receipt.sent!==true){
        actual.status='pending';delete actual.startedAt;delete actual.selectedChannel
        for(const k of decisionFields){if(priorDecision[k]===undefined)delete actual[k];else actual[k]=priorDecision[k]}
        actual.lastCheckReason='session-integration-paused';save(dataDir,after)
        return paused()
      }
      actual.status=receipt===true||receipt?.ok===true?'sent':'uncertain';actual.finishedAt=now()
      actual.reason=actual.status==='sent'?'平台已确认发送':'回执不确定，禁止自动重试'
      if(actual.status==='sent'){
        after.lastSentAt=actual.finishedAt
        after.sentHistory.push({at:actual.finishedAt,uid:r.uid,channel})
      }
      save(dataDir,after);lastCheck={at:now(),reason:actual.reason}
      if(actual.status==='sent'&&currentIdentity())try{await onSent({uid:r.uid,channel,text:replyText,social,
        sentRpid:receipt?.sentRpid||'',sentReceiptId:receipt?.receiptId||'',accountTag:receipt?.accountTag,accountEpoch:receipt?.accountEpoch,
        commentBvid:r.commentBvid,commentRoot:r.commentRoot,
        eventId:r.key||r.taskId,taskId:r.taskId,groupRoot:r.groupRoot||'',at:actual.finishedAt})}
      catch(e){logger.warn?.('已发送回访的本地连续经历投影失败，不重发平台消息：'+clean(e?.message||e,90))}
      return {ok:actual.status==='sent',status:actual.status,channel,uid:r.uid,...decisionTrace}
    }finally{try{if(proof&&!sendStarted)releaseDecision(proof)}finally{busy=false;try{closeSync(fd)}catch{};try{unlinkSync(lockFile)}catch{}}}
  }
  // An explicit, one-row debug review: skip only voluntary deferral, not any
  // configured send quota, quiet period, proof gate or duplicate protection.
  const debugReconsider=key=>{
    // Never silently choose which contact receives a real outbound message.
    // When multiple pending rows exist the operator must target one explicitly.
    if(!key&&read(dataDir).items.filter(x=>x.status==='pending').length>1){
      return {ok:true,skipped:'当前有多条待回访，请在目标待办下点击「DEBUG 此条」以避免误发给其他人'}
    }
    return tick({debug:true,key})
  }
  // Explicit local operator review: only pre-send DM blocks from the RC2
  // miswired inbox/report switches can be reopened. Never replay sent, sending,
  // uncertain, mismatched-provenance or previously claimed records.
  const retryBlocked=async key=>{
    if(busy)return {ok:false,error:'回访发送器正在工作，请稍后再检查'}
    if(!key||key.length>350)return {ok:false,error:'回访标识无效'}
    const cfg=getConfig()||{},at=now(),d=read(dataDir),r=d.items.find(x=>x.key===key)
    if(!r||r.status!=='blocked'||r.reason!=='私信功能关闭'||r.channel!=='dm')return {ok:false,error:'仅允许复核旧版私信开关误拦截记录'}
    if(r.startedAt||r.finishedAt||r.selectedChannel)return {ok:false,error:'发现发送尝试或回执，禁止自动重试'}
    if(at-Number(r.at||0)>7*DAY||at<Number(r.at||0))return {ok:false,error:'记录已超过安全复核期限'}
    if(cfg.masterEnabled!==true||(r.social?cfg.socialTodoCompletionFollowupEnabled!==true:cfg.ownerTodoCompletionFollowupEnabled!==true))return {ok:false,error:'当前未授权完成回访'}
    if(!r.social&&String(r.uid)!==String(cfg.dmOwnerUid||''))return {ok:false,error:'当前主人身份与原请求者不匹配'}
    const tasks=allTasks(),target=(t)=>recipients(t).some(x=>x.channel==='dm'&&x.uid===r.uid&&x.originalMessageId===r.originalMessageId)
    if(!r.originalMessageId)return {ok:false,error:'旧记录缺少可信原消息身份，不能重新排队'}
    if(r.groupRoot){
      const siblings=tasks.filter(t=>parentId(t)===r.groupRoot)
      if(!siblings.length||!siblings.every(t=>TERMINAL.has(t.status)&&target(t))||!siblings.some(t=>t.status==='done'))return {ok:false,error:'子任务尚未结束或来源不一致，禁止重试'}
      if(d.items.some(x=>x!==r&&x.uid===r.uid&&['sent','sending','uncertain'].includes(x.status)&&
        (x.groupRoot===r.groupRoot||siblings.some(t=>String(t.id)===String(x.taskId)))))return {ok:false,error:'同组已有发送或不确定回执，禁止重试'}
    }else{
      const task=tasks.find(t=>String(t.id)===String(r.taskId))
      if(!task||task.status!=='done'||!target(task))return {ok:false,error:'无法核实任务完成与原请求来源'}
      if(d.items.some(x=>x!==r&&String(x.taskId)===String(r.taskId)&&x.uid===r.uid&&['sent','sending','uncertain'].includes(x.status)))return {ok:false,error:'同一任务已有发送或不确定回执，禁止重试'}
    }
    const permission=await canContact({...r,channel:'dm',crossChannel:false})
    if(permission===false||permission?.blocked===true)return {ok:false,error:clean(permission?.reason||'私信无权限',100)}
    // A second read prevents a stale UI action from replacing a new receipt.
    const current=read(dataDir),live=current.items.find(x=>x.key===key)
    if(!live||live.status!=='blocked'||live.reason!=='私信功能关闭'||live.startedAt||live.finishedAt)return {ok:false,error:'回访状态已变化，请刷新'}
    live.status='pending';live.reason='经管理中心明确复核，等待鱼鱼重新考虑';live.nextAt=0;delete live.technicalRecovery;live.at=at
    live.lastCheckAt=at;live.lastCheckReason=live.reason;delete live.nextEligibleAt
    save(dataDir,current)
    return {ok:true,requeued:true,note:'仅重新进入自主考虑队列，不保证发送'}
  }
  const status=()=>{const d=read(dataDir),cfg=getConfig()||{}
    const titles=new Map(allTasks().map(t=>[String(t.id),clean(t.title,100)]))
    return {ok:true,pending:d.items.filter(x=>x.status==='pending').length,lastCheck,locked:existsSync(join(dataDir,'owner-todo-followup.lock')),limits:followupLimits(cfg),
      recent:d.items.slice(-30).map(x=>({key:x.key||'',taskId:x.taskId||'',groupRoot:x.groupRoot||'',
        parentTitle:titles.get(x.groupRoot)||titles.get(x.taskId)||clean(x.topic,80)||'',
        originalMessageId:x.originalMessageId||'',manualRetryable:x.status==='blocked'&&x.reason==='私信功能关闭'&&x.channel==='dm'&&!x.startedAt&&!x.finishedAt,status:x.status,at:x.at,uid:x.uid,channel:x.selectedChannel||x.channel||'dm',
        title:x.title,topic:x.topic||'',reason:x.reason||'',type:x.type||'watch_video',lastCheckAt:x.lastCheckAt||0,
        lastCheckReason:x.lastCheckReason||'',nextEligibleAt:x.nextEligibleAt||x.nextAt||0,groupTotal:x.groupTotal||0,
        lastDecision:x.lastDecision||'',lastDecisionAt:x.lastDecisionAt||0,lastDecisionMode:x.lastDecisionMode||'',
        lastModelInvoked:x.lastModelInvoked!==false,lastDecisionReason:x.lastDecisionReason||'',lastDecisionVoluntary:x.lastDecisionVoluntary===true,
        technicalAttempts:x.technicalAttempts||0,voluntaryDeferrals:x.voluntaryDeferrals||0,technicalRetryAt:x.status==='pending'?(x.technicalRecovery?.retryAt||0):0,
        groupDone:x.groupDone||0,groupDismissed:x.groupDismissed||0,
        eligibility:x.social===true?(cfg.socialTodoCompletionFollowupEnabled===true?'已授权社交回访':'社交回访未授权'):
          String(x.uid)===String(cfg.dmOwnerUid||'')?'主人':'主人 UID 不匹配'}))}}
  return {queue,tick,listCandidates,debugReconsider,status,retryBlocked}
}
