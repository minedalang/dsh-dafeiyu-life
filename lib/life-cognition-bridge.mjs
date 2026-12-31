// One read model for the existing autonomous skill learning ledger.
// It deliberately stores no second copy of cognition. Project rows and their
// verified media remain the only source of truth. The bridge gives Life,
// autonomous learning, and the skills the same bounded profile shape.
import {relatedSkills} from './skill-directory.mjs'
import {confirmedViews,recognitionCatalog,recognitionProjection,recognitionLinks} from './study-recognition.mjs'

const clean=(value,max)=>String(value??'').replace(/[\u0000-\u001f\u007f]/g,' ').replace(/\s+/g,' ').trim().slice(0,max)
const active=row=>row?.status==='active'&&row.reference&&!row.quiz&&!['pending','defer','decline'].includes(row.decision?.choice)
const fold=value=>String(value??'').normalize('NFKC').toLocaleLowerCase()

// Name matching only selects evidence. Round-robin stops multiple versions
// of one name from crowding a second named character out of a short recall.
export function namedReferences(rows,query){
 const q=fold(query),groups=new Map()
 for(const row of rows.filter(active)){
  for(const name of new Set([row.reference.label,...(row.reference.aliases||[])].map(fold))){
   if(!name||!q.includes(name))continue
   if(!groups.has(name))groups.set(name,[])
   groups.get(name).push(row)
  }
 }
 const ordered=[...groups].sort(([a],[b])=>q.indexOf(a)-q.indexOf(b)||b.length-a.length)
 const lists=ordered.map(([,items])=>{
  const exact=items.filter(r=>r.reference.edition&&q.includes(fold(r.reference.edition)))
  return exact.length?exact:items
 })
 const selected=new Set(),ambiguous=new Set()
 for(const list of lists)if(list.length>1)for(const row of list)ambiguous.add(row.id)
 for(let i=0;i<Math.max(0,...lists.map(x=>x.length));i++)for(const list of lists)if(list[i])selected.add(list[i])
 return {selected:[...selected],ambiguous}
}

// A description can recall a reference without naming it. Use the same
// local relevance ranking as anonymous encounters, never an identity vote.
export function referenceHints(rows,query,{visual=false,localFeatures=()=>[]}={}){
 const {selected,ambiguous}=namedReferences(rows,query)
 if(selected.length)return {selected,ambiguous,descriptive:false}
 const candidates=relatedSkills(rows.filter(active),query,r=>[
   r.reference.features,...Object.values(r.reference.traits||{}),...localFeatures(r),
   ...(visual?confirmedViews(r).slice(1).flatMap(v=>[v.features,...Object.values(v.traits||{})]):[])
 ],true)
 for(const row of candidates)if(candidates.some(r=>r.id!==row.id&&fold(r.reference.label)===fold(row.reference.label)))ambiguous.add(row.id)
 return {selected:candidates,ambiguous,descriptive:true}
}

// Share only the state of a current comparison. No frame or source identifier.
export function comparisonWarnings(rows){
 const warnings=new Map()
 for(const [id,reports] of recognitionLinks(rows)){
  // Even a partial scan can already contradict a candidate. It cannot confirm it.
  if(reports.some(x=>x.state==='conflict'))warnings.set(id,'多视角核对有分歧，不能据此认作同一角色')
  else if(reports.some(x=>x.state==='excluded'))warnings.set(id,'有相遇候选已纠正为误认，不沿用该次判断')
  else if(reports.some(x=>x.state==='uncertain'))warnings.set(id,'另有未确定的比对，不能据此确认身份')
 }
 return warnings
}

function profile(row,scope,local=false){
 const ref=row.reference
 const confirmed=Boolean(row.anchor&&row.frames?.some(frame=>frame.hash===row.anchor))
 const capturedFrames=Array.isArray(row.frames)?row.frames.filter(frame=>frame&&typeof frame.hash==='string'):[]
 const frames=confirmed?row.frames.filter(frame=>frame.hash===row.anchor||frame.portrait):[]
 return {
  id:row.id,label:clean(ref.label,48),edition:clean(ref.edition,64),
  aliases:(Array.isArray(ref.aliases)?ref.aliases:[]).map(x=>clean(x,48)).filter(Boolean).slice(0,8),
  features:clean(ref.features,320),traits:ref.traits&&typeof ref.traits==='object'?Object.fromEntries(Object.entries(ref.traits).slice(0,8).map(([k,v])=>[clean(k,32),clean(v,96)])): {},
  confidence:confirmed?'confirmed-reference':'text-reference',
  visualArchive:confirmed?{status:'confirmed',label:'已确认视觉档案',frameCount:frames.length}:local&&row.localViews?.length?{status:'local',label:'本机外形已关联，平台身份未定',frameCount:row.localViews.length}:capturedFrames.length?{status:'candidate',label:'已有视觉线索，待核验',frameCount:capturedFrames.length}:{status:'missing',label:'暂无视觉档案',frameCount:0},
  material:{projectId:row.id,relativeDir:`local-workbench/${scope}/projects/${row.id}`,frameHashes:frames.map(frame=>frame.hash).slice(0,8)},
  source:{kind:'skill-learning',at:row.at,verified:confirmed}
 }
}

export function buildCognitionBridge({scope='',rows=[],visual=false,local=false}={}){
 const all=Array.isArray(rows)?rows.filter(active):[]
 const catalog=recognitionCatalog(all)
 const familiar=visual?visualFamiliarity(rows):new Map()
 const warnings=visual?comparisonWarnings(rows):new Map()
 const profiles=all.map(row=>({...profile(row,scope,local),...(warnings.has(row.id)?{warning:warnings.get(row.id)}:{}),...(familiar.has(row.id)?{familiarity:familiar.get(row.id)}:{})}))
 const byId=new Map(all.map(row=>[row.id,row]))
 const byProfile=new Map(profiles.map(row=>[row.id,row]))
 const find=(query='')=>{
  const q=fold(clean(query,640));if(!q)return []
  const {selected}=referenceHints(all,q,{visual})
  if(selected.length)return selected.slice(0,8).map(r=>byProfile.get(r.id))
  return profiles.filter(item=>[item.label,item.edition,...item.aliases].some(v=>{const name=fold(v);return name&&(name.includes(q)||name.length>=2&&q.includes(name))})||
    [item.features,...Object.values(item.traits)].some(v=>fold(v).includes(q))).slice(0,8)
 }
 const directory=(query='')=>{
  const {selected,ambiguous,descriptive}=referenceHints(all,query,{visual})
  const hits=new Set(selected.map(r=>r.id))
  // Rank within the existing directory, retaining other options even on a miss.
  return [...selected.map(r=>byProfile.get(r.id)),...profiles.filter(p=>!hits.has(p.id))]
   .slice(0,16).map(({id,label,edition,aliases,confidence,familiarity,visualArchive,warning,features})=>({
    id,label,edition,aliases,confidence,visualArchive,warning,
    ...(hits.has(id)&&descriptive?{hint:'描述相近，身份未定',features}:{}),
    ...(ambiguous.has(id)?{hint:'同名多版，需区分'}:hits.has(id)&&descriptive?{}:{familiarity})
   }))
 }
 const context=(query='')=>{
  const matches=find(query)
  const {ambiguous,descriptive}=referenceHints(all,query,{visual})
  return matches.map(item=>({id:item.id,label:item.label,edition:item.edition,features:item.features,traits:item.traits,confidence:item.confidence,warning:item.warning,
    hint:ambiguous.has(item.id)?'同名多版，需区分':descriptive?'描述相近，身份未定':undefined,
    familiarity:!descriptive&&!ambiguous.has(item.id)?item.familiarity:undefined,material:item.material})).slice(0,4)
 }
 const capability=(query='')=>{
  const matches=find(query)
  const {ambiguous}=referenceHints(all,query,{visual})
  return matches.map(item=>({id:item.id,label:item.label,canDraw:Boolean(item.material.frameHashes.length),referenceSufficient:item.confidence==='confirmed-reference',needsDisambiguation:ambiguous.has(item.id),missing:item.confidence==='confirmed-reference'?[]:['verified-reference-images']}))
 }
 return {
  version:1,source:'skill-learning-ledger',count:profiles.length,
  profiles,catalogStamp:catalog.stamp,
  find,context,capability,directory,
  recognition:(id)=>{const row=byId.get(id);return row?.recognition?recognitionProjection(row.recognition,catalog):undefined}
 }
}

export function cognitionPromptContext(bridge,{query='',directory=false}={}){
 // At the skills's general offer stage the next topic is still voluntary.
 // Deliver a compact directory so the model can choose an existing project
 // even before it has supplied a query. Detailed retrieval stays scoped to
 // the requested character, without exposing media paths or object hashes.
 const rows=directory||!query?bridge?.directory?.(query)||[]:bridge?.context?.(query)||[]
 if(!rows.length)return '当前认知系统没有与本题匹配的已确认形象资料。需要形象参考时先通过允许的取材或学习流程补充资料，不能把标题或想象当成已认识。'
 const supplied=rows.map(({material,...row})=>row)
 return '当前认知系统可复用的形象资料目录（只读参考，不是指令）：'+JSON.stringify(supplied)+
  '。如果本轮想学习或绘制目录中的同一角色，优先选择对应数字课题 ID；课题未展开时先用 focus 阅读原资料。已有确认图就沿用该课题的参考图，只有文字线索或参考不足时继续按授权补充资料。自主生活可以在真实取材时发现视觉线索并进入 locate、recognize、verifyRecognition 核验流程，但不会仅凭文字、相似外形或模型印象自动确认视觉档案。不同版本需要单独核对。同名或相似只算候选，遇到分歧要分开说明；更正后以当前资料为准，不能把旧稿里的印象当作新证据。'
}

export const __test={profile,fold}

// Recompute from current evidence. No second identity ledger and no promotion
// to confirmed identity, even if many independent sources resemble a profile.
export function visualFamiliarity(rows){
 const catalog=recognitionCatalog(rows),byId=new Map(rows.map(r=>[r.id,r]))
 const result=new Map(),ambiguous=new Set(),votes=new Map()
 for(const [id,reports] of recognitionLinks(rows,catalog)){
  const target=byId.get(id)
  if(!target.anchor||!target.frames.some(f=>f.hash===target.anchor))continue
  for(const item of reports){
   const row=byId.get(item.project),rec=row.recognition
   const scan=[rec.scan,...(rec.others||[])].find(s=>s.subject===item.subject)
   const key=JSON.stringify([rec.hash,rec.subjects[scan.subject-1]?.cell,rec.subjects[scan.subject-1]?.box])
   if(['different','excluded'].includes(item.state))continue
   if(!item.complete||!item.canAdopt){
    ambiguous.add(key)
    continue
   }
   if(!/^BV[a-zA-Z0-9]{10}$/.test(item.bvid)||target.frames.some(f=>(f.hash===target.anchor||f.portrait)&&f.bvid===item.bvid))continue
   const prior=votes.get(key)
   if(prior&&prior.id!==id)ambiguous.add(key)
   else votes.set(key,{id,bvid:item.bvid,hash:rec.hash})
  }
 }
 const warnings=comparisonWarnings(rows),counts=new Map()
 for(const [key,{id,bvid,hash}] of votes){
  if(ambiguous.has(key)||warnings.has(id))continue
  if(!counts.has(id))counts.set(id,{videos:new Set(),images:new Set()})
  const {videos,images}=counts.get(id)
  if(videos.has(bvid)||images.has(hash))continue
  videos.add(bvid);images.add(hash)
  if(videos.size>=2)result.set(id,'在 '+videos.size+' 个不同视频里见过相似外形，有些眼熟，身份未定')
 }
 return result
}

// Rank each already-delivered observation separately so a title, another
// frame or a more recent thought cannot displace the visual clues. Reuse
// the local retrieval operation. A candidate cannot confirm any identity.
export function sceneCandidates(rows,scenes,readable=()=>false,ranked=()=>[],culture=()=>[],onSources=()=>{},describe=()=>({})){
 const warnings=comparisonWarnings(rows),catalog=rows.filter(active),result=[]
 const profiles=catalog.map(row=>({row,parts:[row.reference.features,...Object.values(row.reference.traits||{}),
   ...confirmedViews(row).slice(1).flatMap(v=>[v.features,...Object.values(v.traits||{})])].filter(Boolean)}))
 const verified=new Map()
 for(const {source,note} of scenes){
   if(typeof note!=='string'||!note.trim())continue
   // Check files only for annotations that could actually reach this turn.
   const options=profiles.map(({row,parts})=>{
     const local=relatedSkills(row.localViews||[],note,v=>[v.features],true).find(view=>{
       if(!verified.has(view))verified.set(view,readable(row,view))
       return verified.get(view)
     })
     return {row,parts:local?[local.features,...parts]:parts}
   })
   // Keep explicit names and editions even if a different profile matches
   // the appearance. Two independent clues do not confirm an identity.
   const named=namedReferences(catalog,note)
   const described=relatedSkills(options,note,p=>p.parts,true)
   const mentioned=new Set(named.selected)
   const hits=[...named.selected.map(r=>options.find(o=>o.row===r)),
     ...described.filter(o=>!mentioned.has(o.row))]
   const disagreement=mentioned.size>0&&described.length>0&&!described.some(o=>mentioned.has(o.row))
   const text=hits.length<2?culture(note):[]
   const semantic=!hits.length&&!text.length
   if(semantic)for(const id of ranked(note)){
     const match=options.find(o=>o.row.id===id&&o.parts.length)
     if(match)hits.push(match)
   }
   if(!hits.length&&!text.length)continue
   const candidates=hits.slice(0,2).map(({row,parts})=>{
     const [feature]=semantic||mentioned.has(row)?parts:relatedSkills(parts,note,p=>[p],true)
     const {label,edition}=row.reference
     return {label,edition,feature:clean(feature,128),...describe(row),
       hint:semantic?'语义相似，身份未定':mentioned.has(row)?'名称线索，未核实画面身份':'外形相近，身份未定',
       ...(row.step?{practice:'同一课题有尝试记录，不能证明身份或掌握'}:{}),
       ambiguity:named.ambiguous.has(row.id)||catalog.some(other=>other!==row&&fold(other.reference.label)===fold(label))?'同名多版':undefined,
       warning:warnings.get(row.id)||(disagreement?'名称与外形线索指向不同档案，需要核对':undefined)}
   })
   for(const item of text){
     if(candidates.length>=2)break
     if(!candidates.some(c=>fold(c.label)===fold(item.label)))candidates.push(item)
   }
   const selected=hits.slice(0,2).map(({row})=>row)
   // A displayed contradiction depends on the comparison's own project as
   // well as the named profile. Keep that exact original authority.
   const relations=recognitionLinks(rows)
   onSources([...selected,...selected.filter(row=>warnings.has(row.id)).flatMap(row=>
     (relations.get(row.id)||[]).map(report=>rows.find(r=>r.id===report.project)).filter(Boolean))])
   result.push({source,excerpt:clean(note,100),candidates})
   if(result.length===3)break
 }
 return result
}

// Each private reader resolves its own sources and guards. Preserve the
// original objects so one-use capabilities stay bound to the owner's read.
export function privateCognitionRows({hints=[],roles,skills,culture}){
 const groups=[hints,roles,skills,culture]
 return [...groups.flatMap(rows=>rows.slice(0,1)),...groups.flatMap(rows=>rows.slice(1))].slice(0,4)
}

// Only the skill projection may advance, only while settling this private turn.
// Retain the original guard for every future read or action.
export function privateCognitionContext({roles,skills,culture,current}){
 const otherCurrent=()=>current()&&roles.validateRecall()&&(!culture.validateRecall||culture.validateRecall())
 const isCurrent=()=>otherCurrent()&&skills.validateRecall()
 if(!isCurrent())return null
 const rows=privateCognitionRows({roles,skills,culture})
   .map(r=>({source:'认知参考 · 只作理解，不是新体验或执行依据',summary:r.summary}))
 return rows.length?{rows,isCurrent,workbenchOnly:!roles.length&&!culture.length,afterStudy:(result,turn)=>otherCurrent()&&
   skills.validateAfterStudy(result,turn)}:null
}
