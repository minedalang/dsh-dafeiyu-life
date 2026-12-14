/** Read-only, account-bound video-tool receipts from one headless round.
 * A metadata or text-tool receipt is not proof of full video watching.
 * The Python side writes bounded tool outcomes, never titles, comments,
 * subtitles, prompts, account identifiers or credentials.
 */
import {existsSync,lstatSync,readFileSync,unlinkSync} from 'node:fs'
import {join} from 'node:path'
import {dayKey} from './state.mjs'

const ROUND=/^[a-f0-9]{24}$/
const BV=/^BV[0-9A-Za-z]{10}$/
const TOOLS=new Set(['bili_search','bili_home_recommendations','bili_video_info','bili_subtitle',
  'bili_comments','bili_transcribe_safe','bili_preview_vision','bili_watch_video','bili_ledger_mark'])
const integer=value=>Number.isSafeInteger(value)&&value>=0?value:0

export function summarizeVideoFunnel(events,{views=1000,likes=10,replies=3}={}){
  const byVideo=new Map(),candidates=new Set()
  let searches=0,homeReads=0,toolErrors=0,toolCancelled=0
  const get=bv=>{
    if(!byVideo.has(bv))byVideo.set(bv,{bvid:bv,metadata:false,content:false,subtitle:false,
      comments:false,visualAttempted:false,visualVerified:false,selected:false,skipped:false,duplicate:false,metadataError:false,heatInsufficient:false})
    return byVideo.get(bv)
  }
  for(const e of (Array.isArray(events)?events:[]).slice(0,240)){
    if(!e||!TOOLS.has(e.tool))continue
    const ok=e.ok===true
    if(!ok)toolErrors++
    if(e.cancelled===true&&!ok)toolCancelled++
    if(e.tool==='bili_search'||e.tool==='bili_home_recommendations'){
      if(ok){if(e.tool==='bili_search')searches++;else homeReads++}
      for(const bv of Array.isArray(e.candidates)?e.candidates.slice(0,50):[])
        if(BV.test(String(bv)))candidates.add(String(bv))
      continue
    }
    if(!BV.test(String(e.bvid||'')))continue
    const row=get(e.bvid)
    if(e.tool==='bili_video_info'){
      if(ok){
        row.metadata=true
        const stats=e.stat||{}
        row.heatInsufficient=(integer(views)>0&&integer(stats.view)<integer(views))||
          (integer(likes)>0&&integer(stats.like)<integer(likes))||
          (integer(replies)>0&&integer(stats.reply)<integer(replies))
      }else row.metadataError=true
    }else if(e.tool==='bili_subtitle'&&ok&&e.content===true){row.content=true;row.subtitle=true}
    else if(e.tool==='bili_comments'&&ok&&e.content===true){row.content=true;row.comments=true}
    else if(e.tool==='bili_transcribe_safe'&&ok&&e.content===true)row.content=true
    else if(e.tool==='bili_watch_video'){
      if(e.speech===true){row.content=true;row.subtitle= e.subtitle===true||row.subtitle}
      if(e.visualAttempted===true)row.visualAttempted=true
      if(e.visual===true)row.visualVerified=true
    }
    else if(e.tool==='bili_preview_vision'){
      row.visualAttempted=true
      if(ok&&e.visual===true)row.visualVerified=true
    }else if(e.tool==='bili_ledger_mark'&&ok){
      if(e.status==='picked')row.selected=e.recorded===true||row.selected
      if(e.status==='skipped')row.skipped=true
      if(e.duplicate===true)row.duplicate=true
    }
  }
  const rows=[...byVideo.values()]
  return {
    source:'tool-receipts-not-complete-watching',searches,homeReads,
    candidates:candidates.size||null,metadataVerified:rows.filter(r=>r.metadata).length,
    contentRead:rows.filter(r=>r.content).length,
    subtitleRead:rows.filter(r=>r.subtitle).length,
    commentRead:rows.filter(r=>r.comments).length,
    // Distinct BVs, not number of frames or a claim of complete viewing.
    visualAttempted:rows.filter(r=>r.visualAttempted).length,
    visualVerified:rows.filter(r=>r.visualVerified).length,
    selected:rows.filter(r=>r.selected).length,
    skipped:rows.filter(r=>r.skipped).length,
    duplicate:rows.filter(r=>r.duplicate).length,
    heatInsufficient:rows.filter(r=>r.metadata&&r.heatInsufficient).length,
    metadataFailed:rows.filter(r=>r.metadataError&&!r.metadata).length,
    notDeepRead:candidates.size?Math.max(0,[...candidates].filter(bv=>!byVideo.get(bv)?.content).length):null,
    toolErrors,toolCancelled,
    // BV alone is public; do not persist any title or user-generated text.
    rows:rows.filter(r=>r.selected||r.visualAttempted||r.skipped||r.duplicate||r.heatInsufficient||r.metadataError).slice(0,40)
  }
}

export function consumeVideoFunnel({stateDir,roundId,config={}}={}){
  if(!ROUND.test(String(roundId||''))||!stateDir)return null
  const folder=join(stateDir,'video-round-observations'),file=join(folder,roundId+'.jsonl')
  try{
    if(!existsSync(folder)||lstatSync(folder).isSymbolicLink()||!lstatSync(folder).isDirectory())return null
    if(!existsSync(file))return null
    const stat=lstatSync(file)
    if(!stat.isFile()||stat.isSymbolicLink()||stat.size>96_000)return null
    const data=readFileSync(file,'utf8')
    const events=data.split('\n').filter(Boolean).slice(0,240).map(line=>{
      try{return JSON.parse(line)}catch{return null}
    }).filter(Boolean)
    // The exact round ID was created by the host; consume only this file.
    const result=summarizeVideoFunnel(events,{
      views:config.minVideoViews,likes:config.minVideoLikes,replies:config.minVideoReplies})
    try{unlinkSync(file)}catch{}
    return result
  }catch{return null}
}

export function videoFunnelReport(funnel,{targetRead=8,targetPick=4}={}){
  if(!funnel)return ''
  const value=n=>n===null?'未观测到':String(n)
  const lines=[`#### 本轮视频探索漏斗（工具真实回执，不等于完整观看）`,
    `参考范围（不用于要求补齐或判断是否完成）：候选资料核验约 ${targetRead} 条、自主入选约 ${targetPick} 条；实际：搜索 ${funnel.searches} 次、首页读取 ${funnel.homeReads} 次、候选 ${value(funnel.candidates)} 条、详情核实 ${funnel.metadataVerified} 条、取得字幕/非空评论等内容证据 ${funnel.contentRead} 条、入选工具回执 ${funnel.selected} 条；尝试视觉观察 ${funnel.visualAttempted||0} 条 BV，其中 ${funnel.visualVerified||0} 条有可信采样画面描述回执。`,
    `可核验分类：热度未达标 ${funnel.heatInsufficient} 条、手动跳过 ${funnel.skipped} 条、重复记录 ${funnel.duplicate} 条、详情读取失败 ${funnel.metadataFailed} 条、工具失败 ${funnel.toolErrors} 次（其中取消 ${funnel.toolCancelled||0} 次）、候选未额外阅读字幕/评论 ${value(funnel.notDeepRead)} 条（入选前属于正常现象）。`,
    `注意：候选只是平台搜索/首页返回；详情/字幕/评论回执不代表看过画面或听过音频。跳过原因仅统计有工具证据的类别；缺少证据时不能推断鱼鱼的内心判断。`]
  // These numbers are only the owner's approximate exploration budget. Never
  // turn a model's voluntary stop into a deficit or unfinished assignment.
  lines.push('参考范围不是完成条件；无论是否达到参考值，均不能由工具统计推断鱼鱼想继续、想评论或为什么停止。')
  for(const r of funnel.rows.slice(0,20)){
    const states=[]
    if(r.selected)states.push('已入选')
    if(r.visualVerified)states.push('取得采样画面描述回执')
    else if(r.visualAttempted)states.push('画面观察未取得可核实描述')
    if(r.skipped)states.push('标记跳过')
    if(r.duplicate)states.push('重复')
    if(r.heatInsufficient)states.push('热度未达标')
    if(r.metadataError&&!r.metadata)states.push('详情核实失败')
    lines.push(`- [${r.bvid}](https://www.bilibili.com/video/${r.bvid})：${states.join('、')}`)
  }
  return lines.join('\n')
}

/** The original subprocess funnel and a Life Episode are different sources.
 * Project only retained canonical steps for the requested local day; never
 * manufacture subprocess exits, tool totals, selected rows, or a full view.
 * The result contains no BV, title, UID, model prose or private content.
 */
export function projectEpisodeVideoReport(rows,{day,now=Date.now()}={}){
  const counts={homeSteps:0,searchSteps:0,metadataSteps:0,creatorSteps:0,discussionSteps:0,visualSteps:0,
    retainedCandidateVideos:0,candidateStepsWithoutSnapshot:0,metadataVideos:0,discussionVideos:0,visualVideos:0,
    nativeHomeSteps:0,legacyHomeSelectionSteps:0,unknownHomeSteps:0,legacyHomeSelectedVideos:0,
    discussionRowsRead:0,discussionStepsWithoutCount:0,visualFrames:0,subtitleSteps:0,asrSteps:0,visualStepsWithoutSpeechReceipt:0,subtitleOnlyReceipts:0,asrOnlyReceipts:0,
    contentEvidenceVideos:0,subtitleVideos:0,asrVideos:0,nonemptyDiscussionVideos:0,candidateVideosWithoutRetainedContentEvidence:0,
    verifiedLikes:0,verifiedCollections:0,verifiedFollows:0,verifiedComments:0,uncertainWrites:0}
  const candidates=new Set(),legacySelected=new Set(),metadata=new Set(),discussion=new Set(),visual=new Set()
  const subtitles=new Set(),asr=new Set(),nonemptyDiscussion=new Set()
  for(const step of rows){
    if(!Number.isSafeInteger(step?.at)||step.at<=0||step.at>now||dayKey(new Date(step.at))!==day)continue
    const bv=BV.test(String(step.bvid||''))?step.bvid:''
    if(['browse-home','browse-home-more','search'].includes(step.action)){
      const isSearch=step.action==='search'
      if(isSearch)counts.searchSteps++;else counts.homeSteps++
      if(!isSearch){
        if(step.homeReceipt==='verified-home-picks')counts.legacyHomeSelectionSteps++
        else if(step.homeReceipt==='verified-home-candidates'||step.action==='browse-home-more')counts.nativeHomeSteps++
        else counts.unknownHomeSteps++
      }
      const exact=(Array.isArray(step.relatedVideos)?step.relatedVideos:[]).filter(x=>BV.test(String(x?.bvid||'')))
      if(!isSearch&&step.homeReceipt==='verified-home-picks'){
        for(const x of exact)legacySelected.add(x.bvid)
      }else if(isSearch||step.homeReceipt==='verified-home-candidates'||step.action==='browse-home-more'){
        if(!exact.length)counts.candidateStepsWithoutSnapshot++
        for(const x of exact)candidates.add(x.bvid)
      }else if(!exact.length)counts.candidateStepsWithoutSnapshot++
    }else if(step.action==='inspect-video'&&bv){counts.metadataSteps++;metadata.add(bv)}
    else if(step.action==='inspect-creator-space'&&bv)counts.creatorSteps++
    else if(step.action==='inspect-video-discussion'&&bv){
      counts.discussionSteps++;discussion.add(bv)
      if(Number.isSafeInteger(step.discussionCount)&&step.discussionCount>=0&&step.discussionCount<=10){
        counts.discussionRowsRead+=step.discussionCount
        if(step.discussionCount>0)nonemptyDiscussion.add(bv)
      }
      else counts.discussionStepsWithoutCount++
    }
    else if(step.action==='video-speech-receipt'&&bv){
      if(step.speechSource==='official-subtitles'){counts.subtitleOnlyReceipts++;subtitles.add(bv)}
      else if(step.speechSource==='machine-asr'){counts.asrOnlyReceipts++;asr.add(bv)}
    }
    else if(step.action==='life-write-outcome'&&bv){
      const field={like_video:'verifiedLikes',collect_video:'verifiedCollections',follow_creator:'verifiedFollows',comment_video:'verifiedComments'}[step.writeAction]
      if(field&&Object.hasOwn(counts,field)){
        if(step.writeStatus==='verified')counts[field]++
        else if(step.writeStatus==='uncertain')counts.uncertainWrites++
      }
    }
    else if(step.action==='observe-video'&&bv&&Number.isSafeInteger(step.frameCount)&&step.frameCount>0&&step.frameCount<=48){counts.visualSteps++;visual.add(bv);counts.visualFrames+=step.frameCount
      if(step.speechSource==='official-subtitles'){counts.subtitleSteps++;subtitles.add(bv)}
      else if(step.speechSource==='machine-asr'){counts.asrSteps++;asr.add(bv)}
      else counts.visualStepsWithoutSpeechReceipt++
    }
  }
  counts.retainedCandidateVideos=candidates.size;counts.legacyHomeSelectedVideos=legacySelected.size;counts.metadataVideos=metadata.size
  counts.discussionVideos=discussion.size;counts.visualVideos=visual.size
  // Same evidence meaning as the old funnel: nonempty comments or verified
  // text sources, counted once per BV. This is a retained-day projection,
  // never a claim that missing records mean a tool was not called.
  const content=new Set([...subtitles,...asr,...nonemptyDiscussion])
  counts.contentEvidenceVideos=content.size;counts.subtitleVideos=subtitles.size;counts.asrVideos=asr.size
  counts.nonemptyDiscussionVideos=nonemptyDiscussion.size
  counts.candidateVideosWithoutRetainedContentEvidence=[...candidates].filter(bv=>!content.has(bv)).length
  const recorded=counts.homeSteps+counts.searchSteps+counts.metadataSteps+counts.creatorSteps+counts.discussionSteps+counts.visualSteps+
    counts.verifiedLikes+counts.verifiedCollections+counts.verifiedFollows+counts.verifiedComments+counts.uncertainWrites+counts.subtitleOnlyReceipts+counts.asrOnlyReceipts
  if(!recorded)return {state:'no-retained-evidence',text:'当前账号的保留账本中没有该日可核验的 Life 视频探索步骤；不能据此认定当日没有活动。'}
  return {state:'available',counts,text:[
    '#### Life Episode 公开视频探索回执（含旧轮后续章节）',
    `保留账本：首页相关 ${counts.homeSteps} 步（原生发现 ${counts.nativeHomeSteps}，旧轮入选接续 ${counts.legacyHomeSelectionSteps}，来源未确定 ${counts.unknownHomeSteps}），公开搜索 ${counts.searchSteps} 步，资料核验 ${counts.metadataSteps} 步（${counts.metadataVideos} 条不同视频），创作者公开作品核验 ${counts.creatorSteps} 步，评论区读取 ${counts.discussionSteps} 步（${counts.discussionVideos} 条不同视频），取得可信采样画面 ${counts.visualSteps} 步（${counts.visualVideos} 条不同视频）。`,
    `原生首页与搜索步骤中保留的候选：${counts.retainedCandidateVideos} 条不同视频；旧轮入选接续保留 ${counts.legacyHomeSelectedVideos} 条不同视频（不计入原生候选）；${counts.candidateStepsWithoutSnapshot} 步没有可核验的具体候选快照。候选是保留记录，并非平台返回总量。`,
    `评论区读取：有精确条数的步骤合计返回 ${counts.discussionRowsRead} 条评论记录（允许重复，不等于独立评论数）；${counts.discussionStepsWithoutCount} 步未保留条数。可信视觉采样共 ${counts.visualFrames} 格回执（不等于完整观看）。`,
    `视觉观察步骤同时保留的可信文本来源：官方字幕 ${counts.subtitleSteps} 步，本地机器转写 ${counts.asrSteps} 步；${counts.visualStepsWithoutSpeechReceipt} 步未保留可信文本来源回执（不能推断未读取）。视觉未核验但独立文本来源已核验：官方字幕 ${counts.subtitleOnlyReceipts} 次、机器转写 ${counts.asrOnlyReceipts} 次（不计视觉或生活步骤）。机器转写不代表听过原声或完整音频。`,
    `保留内容证据涉及 ${counts.contentEvidenceVideos} 条不同视频（官方字幕 ${counts.subtitleVideos}，机器转写 ${counts.asrVideos}，非空评论区 ${counts.nonemptyDiscussionVideos}；类别可重叠）。原生候选中 ${counts.candidateVideosWithoutRetainedContentEvidence} 条没有该日留存的上述内容证据，不能据此推断未曾读取。`,
    `留存的平台动作结算：点赞 ${counts.verifiedLikes} 次、收藏 ${counts.verifiedCollections} 次、关注 ${counts.verifiedFollows} 次、主评论 ${counts.verifiedComments} 次；明确登记的未知结果 ${counts.uncertainWrites} 次（不计成功）。组合动作逐项计数，未登记时间的未知组合状态仍由原事务诊断查看。成功回执不等于评论公开可见。`,
    '这是当前账号的有界历史步骤，不是完整工具调用漏斗、子进程退出回执或完整观看证明。未保留的记录、工具失败、未保留的字幕/音频观察、评论考虑和其他未决发送不能由这些数字推断。'
  ].join('\n')}
}

/** Same authenticated account and generation before and after the local read.
 * Existing report off suppresses this projection, not the source ledger.
 */
export function readEpisodeVideoReport({day,now=Date.now(),reportLevel,getAccountTag,getAccountGeneration,readEvidence}={}){
  if(reportLevel==='off')return {state:'disabled',text:''}
  const unavailable={state:'unavailable',text:'当前账号的 Life 视频探索回执暂不可读取。'}
  try{
    const scope=getAccountTag(),generation=getAccountGeneration()
    if(!scope)return unavailable
    const rows=readEvidence()
    if(!Array.isArray(rows)||getAccountTag()!==scope||getAccountGeneration()!==generation)return unavailable
    return projectEpisodeVideoReport(rows,{day,now})
  }catch{return unavailable}
}

/** The same owner report can include the authoritative selection-day count.
 * The asynchronous local read must not return the old account's report. */
export async function readEpisodeVideoReportWithSelection(options={}){
  const {getAccountTag,getAccountGeneration,readSelection,getReportLevel=()=>options.reportLevel}=options
  const unavailable={state:'unavailable',text:'当前账号的 Life 视频探索回执暂不可读取。'}
  try{
    if(getReportLevel()==='off')return {state:'disabled',text:''}
    const scope=getAccountTag(),generation=getAccountGeneration()
    const report=readEpisodeVideoReport(options)
    if(!scope||!['available','no-retained-evidence'].includes(report.state))return report
    let selection
    try{selection=await readSelection()}catch{}
    if(getReportLevel()==='off')return {state:'disabled',text:''}
    if(getAccountTag()!==scope||getAccountGeneration()!==generation)return unavailable
    const selectedCount=selection?.ok===true&&Number.isSafeInteger(selection.count)&&selection.count>=0?selection.count:null
    const text=selectedCount===null?'原账号选片账本暂不可核验，不能据此认定没有入选。':
      `原账号 SQLite 选片账本：该日 ${selectedCount} 条不同入选视频（含旧轮与原生入选，不代表观看、评论或本报告候选数）。`
    return {...report,selectedCount,text:report.text+'\n'+text}
  }catch{return unavailable}
}
