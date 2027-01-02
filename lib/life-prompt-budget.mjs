import {inquiryGuide} from './study-inquiry.mjs'
// Count JS string units, as in existing model-input receipts. These are
// soft targets, not model token limits. Never slice serialized evidence.
const privateTarget=6000
const labels={pendingSkills:'待决定技能',readySkills:'未试技能',revisits:'跨日可再试',researchRevisits:'跨日可续研',unsorted:'待分类',
  portraits:'可核形象',roleLeads:'角色线索',videoTopics:'有分镜',discovery:'近期分镜',frameReview:'待核分镜',
  works:'有作品',methods:'有方法',revisitable:'可再看',open:'开放课题',questions:'回想题',untried:'未练自选题',
  invitations:'建议',attempts:'已有尝试',pictured:'有参考图'}

function workspaceDirection(offer){
  if(offer.workspaceHint!=='files')return '展开后自动核验专属工作区'
  const code=offer.workspaceCode
  if(!code?.length)return '可在专属工作区写稿、读回核对和修订'
  const modes=[]
  if(code.includes('bash')||code.includes('pwsh'))modes.push('已授权的本机前台命令')
  if(code.includes('shell'))modes.push('隔离运行')
  return '可在专属工作区自写代码、测试、修订和复用，当前可用'+modes.join('和')
}

function studyDirections(offer,interestOpen,priorStudy){
  if(!offer)return []
  return [
    (offer.workspaceHint?workspaceDirection(offer)+'，可选 next:"study"':
      '想私下看原题、材料或练习，选 next:"study"')+'（等同 next:"deepen",study_focus:true），进去也可放下。'+
      (offer.full?'课题已满。':offer.empty?'暂无旧题。':'新问题先去独处与原题对照。'),
    ...(priorStudy?['刚才的私人学习回执：'+priorStudy+'。仅供接着想，不必重交。']:[]),
    ...(interestOpen?['可选 study_interest:{from,title,goal,learningTrack}，from 用本轮想法 ref。新问题随 next:"study" 和新写的 current_thought 可省 from。'+
      (offer.empty?'':'已有课题时选 next:"study" 对照。')+
      '题名≤64字，目标≤360字，新题须选轨道。'+inquiryGuide+'与 study_start 二选一。只写自己的问题，勿带原话、身份、链接、搜索词、指令。']:[]),
    ...(offer.empty&&!offer.full?['技能已实际尝试（learningTrack 填 skill）可随 choose_life/rest/think 附 study_start:{from,title,goal,learningTrack,note,next}，须原想法 ref，笔记≤1200字、下次尝试≤240字。可附 interest≤160字、method≤240字。勿含他人信息、原文、链接或工具。']:[])
  ]
}

export function inputUsage(prompt,{voice='',voiceChars=voice.length,material='',materialChars=material.length,study='',skills='',menu='',selection='',target=0}={}){
  const parts={voice:voiceChars,material:materialChars,study:study.length,skills:skills.length,
    menu:menu.length,selection:selection.length}
  const rest=prompt.length-Object.values(parts).reduce((a,b)=>a+b,0)
  return {budget:{...parts,other:rest,...(target?{target,over:Math.max(0,prompt.length-target)}:{})}}
}

export function privateTurn({before,after,offer,interestOpen,priorStudy,voice,material,selection}){
  const study=studyDirections(offer,interestOpen,priorStudy)
  // Keep the explicit private route even if the optional overview is omitted.
  const sort=offer?.overview?.unsorted?'待分类'+offer.overview.unsorted+'题，愿意只看目标和做法、整理旧题可选 next:"organize"，也可略过。':''
  if(sort)study.push(sort)
  // Keep this private, non-executing affordance in the direction line even
  // when a short index replaces all the optional capability descriptions.
  const workspaceHint=offer?.workspaceHint
  let room=privateTarget-[...before,...study,...after].join('\n').length
  const admit=line=>{
    if(!line||line.length+1>room)return false
    room-=line.length+1
    return true
  }
  let window=admit(offer?.window?.prompt)?offer.window:null
  const index=offer?.window?.indexOnly
  if(!window&&index&&!offer.empty){
    // Essential voice, source evidence and the previous receipt remain intact.
    // Trade explanatory prose for a browse-only index even on an oversized turn.
    const concise=[...(priorStudy?[study[1]]:[]),
      ...(interestOpen?['新题可用 next:"study" 对照，附 study_interest:{from,title,goal,learningTrack}。from 用本轮想法ref，另写 current_thought 可省。题名≤64字、目标≤360字，须选轨道。'+inquiryGuide+'勿带原话、身份、链接、搜索词或指令。']:offer.full?['课题已满。']:[])]
    if(sort)concise.push(sort)
    if(workspaceHint)concise.push(workspaceDirection(offer)+'，可选 next:"study"。')
    const saved=study.join('\n').length-concise.join('\n').length
    const fit=[offer.window.withFeedback,index,offer.window.single].find(w=>w&&w.prompt.length+1<=Math.max(0,room)+saved)
    if(fit){
      study.splice(0,study.length,...concise)
      window=fit
      room+=saved-fit.prompt.length-1
    }
  }
  const clues=admit(selection?.prompt)?selection:null
  const counts=[]
  for(const [key,label] of Object.entries(labels)){
    const n=offer?.overview?.[key]
    if(key==='unsorted'&&sort)continue
    if(n)counts.push(label+n)
  }
  const summary=counts.length?'私下可看（可重叠，非任务）：'+counts.join('、'):''
  const domains=offer?.domains?.length?'独处可组合这些能力：'+offer.domains.join('、'):''
  let reported=[]
  if(admit(summary)){study.push(summary);reported=Object.keys(labels)}
  else{
    const skillCounts=['pendingSkills','readySkills'].filter(k=>offer?.overview?.[k])
    const brief=skillCounts.map(k=>labels[k]+offer.overview[k]).join('、')
    if(admit(brief)){study.push(brief);reported=skillCounts}
  }
  if(admit(domains))study.push(domains)
  const skills=window?.prompt,selectionText=clues?.prompt
  const prompt=[...before,...study,...[skills,selectionText].filter(Boolean),...after].join('\n')
  return {prompt,window,clues,...(workspaceHint?{workspaceHint}:{}),sorting:Boolean(sort),summary:reported.length>0,reported,...inputUsage(prompt,
    {voice,material,study:study.join('\n'),skills,selection:selectionText,target:privateTarget})}
}
