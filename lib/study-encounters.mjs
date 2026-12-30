// Evidence lives on the frame-owning journal, never in a second identity store.
import {relatedSkills} from './skill-directory.mjs'
import {createHash} from 'node:crypto'
import {validRecognition,parseSubjects,parseComparison} from './study-recognition.mjs'
const positive=n=>Number.isSafeInteger(n)&&n>0
const digest=s=>typeof s==='string'&&/^[0-9a-f]{64}$/.test(s)
const key=parts=>createHash('sha256').update(JSON.stringify(parts)).digest('hex')
const active=r=>r.status==='active'&&!r.quiz&&!['pending','defer','decline'].includes(r.decision?.choice)
const fields=(v,names)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).every(k=>names.includes(k))
export function validSightings(row){
  const list=row.sightings
  return list===undefined||Array.isArray(list)&&list.length<=8&&new Set(list.map(s=>s?.hash)).size===list.length&&
    list.every(s=>fields(s,['hash','entry','subjects','pair','withdrawn'])&&positive(s.entry)&&s.entry<=row.number&&
      validRecognition({hash:s.hash,at:1,subjects:s.subjects},row.frames||[])&&s.subjects.length>0&&
      (s.withdrawn===undefined||Array.isArray(s.withdrawn)&&s.withdrawn.length<s.subjects.length&&
        new Set(s.withdrawn).size===s.withdrawn.length&&s.withdrawn.every(n=>positive(n)&&n<=s.subjects.length))&&
      (s.pair===undefined||fields(s.pair,['target','subject','comparison'])&&digest(s.pair.target)&&
        positive(s.pair.subject)&&s.pair.subject<=s.subjects.length&&parseComparison(s.pair.comparison)))
}

// Rebuild every time. A deleted, re-localized, paused or named reference
// cannot silently inherit its former visual relationships.
export function encounterDirectory(rows){
  const all=[],byKey=new Map(),byFrame=new Map()
  const visible=rows.filter(active)
  const confirmed=new Set(visible.flatMap(row=>(row.frames||[]).filter(f=>f.portrait||row.anchor===f.hash).map(f=>f.hash)))
  for(const row of visible)for(const s of row.sightings||[]){
    const frame=row.frames.find(f=>f.hash===s.hash)
    if(!frame||confirmed.has(s.hash))continue
    s.subjects.forEach((subject,i)=>{
      // Stable original positions prevent a withdrawn subject's links moving to its neighbour.
      if(s.withdrawn?.includes(i+1))return
      const ref=key([row.id,s.entry,frame.hash,i]),pair=s.pair?.subject===i+1?s.pair:null
      const entry={row,frame,subject,ref,pair,position:i+1}
      byKey.set(ref,entry)
      // A copied frame is one observation. Never count its aliases as votes.
      const place=key([s.hash,subject.cell,subject.box])
      if(!byFrame.has(place)){byFrame.set(place,entry);all.push(entry)}
      entry.canonical=byFrame.get(place)
    })
  }
  const groups=new Map(all.map(e=>[e,[e]])),related=new Map()
  for(const e of all){
    const target=byKey.get(e.pair?.target)?.canonical
    if(!target||target.frame.bvid===e.frame.bvid||target.frame.hash===e.frame.hash)continue
    related.set(e,target)
    if(e.pair.comparison.verdict!=='similar')continue
    const a=groups.get(e),b=groups.get(target)
    if(a===b||a.some(x=>b.some(y=>x.frame.hash===y.frame.hash||x.frame.bvid===y.frame.bvid)))continue
    const union=[...a,...b]
    for(const item of union)groups.set(item,union)
  }
  // A contradictory edge invalidates transitive grouping. Report direct
  // evidence, never claim the drawings depict the same individual.
  const ambiguous=new Set()
  for(const [e,t] of related)if(e.pair.comparison.verdict!=='similar'&&groups.get(e)===groups.get(t))ambiguous.add(groups.get(e))
  const cards=all.map(e=>{
    const group=groups.get(e),peer=related.get(e),conflict=ambiguous.has(group)
    return {project:e.row.id,frame:e.row.frames.indexOf(e.frame)+1,subject:e.position,cell:e.subject.cell,box:e.subject.box,features:e.subject.features,doubt:e.subject.doubt,
      count:conflict?1:group.length,...(peer?{verdict:conflict?'uncertain':e.pair.comparison.verdict,
        evidence:e.pair.comparison.evidence,comparedProject:peer.row.id,comparedFrame:peer.row.frames.indexOf(peer.frame)+1,comparedSubject:peer.position}:{} )}
  })
  return {cards,sources(card){
    const entry=all[cards.indexOf(card)]
    return entry?[...new Set([...groups.get(entry),related.get(entry)].filter(Boolean).map(e=>e.row))]:[]
  },choose(frame,pick){
    const usable=e=>e.frame.hash!==frame.hash&&e.frame.bvid!==frame.bvid
    if(pick!==undefined){
      if(!fields(pick,['project','frame','subject']))return
      return all.find((e,i)=>usable(e)&&['project','frame','subject'].every(k=>cards[i][k]===pick[k]))
    }
    const candidates=all.filter(usable).sort((a,b)=>b.row.at-a.row.at||b.row.frames.indexOf(b.frame)-a.row.frames.indexOf(a.frame))
    // Captions only select an older crop for actual visual comparison.
    return relatedSkills(candidates,frame.summary,e=>[e.subject.features])[0]
  }}
}

export function recordEncounter(answer,frame,prior,peer,now){
  if(!answer||typeof answer!=='object'||Array.isArray(answer))return
  const {unidentified,comparison,...located}=answer
  const recognition=parseSubjects(located,frame,now)
  if(!recognition)return
  // An older model may only report named subjects. A missing or malformed
  // optional field cannot erase a prior sighting. An explicit [] can.
  if(!Array.isArray(unidentified)||new Set(unidentified).size!==unidentified.length||
    !unidentified.every(i=>positive(i)&&recognition.subjects[i-1]))return {recognition}
  const sightings=(prior.sightings||[]).filter(s=>s.hash!==frame.hash)
  if(unidentified.length){
    const subjects=unidentified.map(i=>recognition.subjects[i-1])
    const sight={hash:frame.hash,entry:(prior.number||0)+1,subjects}
    if(peer&&fields(comparison,['subject','verdict','evidence'])){
      const {subject,...report}=comparison
      const index=unidentified.indexOf(subject)
      if(index>=0&&parseComparison(report))sight.pair={target:peer.ref,subject:index+1,comparison:report}
    }
    sightings.push(sight)
  }
  return {recognition,...(sightings.length||prior.sightings?{sightings}: {})}
}
