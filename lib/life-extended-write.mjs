/** Host-owned references for approved native video writes. No new ledger or grant. */
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {listCommentMemes,getCommentMemePreview} from './comment-meme-library.mjs'
import {buildNativeCommentMemePrompt} from './comment-meme-prompt.mjs'
import {exactVideoAction,VIDEO_ACTION_KIND} from './life-action-protocol.mjs'
export const EXTENDED_VIDEO_WRITES=Object.freeze(['comment_meme','unfollow_creator','delete_folder'])
export const isExtendedVideoWrite=action=>EXTENDED_VIDEO_WRITES.includes(action)
export const commentWrite=action=>action==='comment_video'||action==='comment_meme'
export const sameEpisodeWrite=(a,b)=>a===b||(commentWrite(a)&&commentWrite(b))
export function extendedWriteCandidate({scope,bvid,action,target,detail,label,count}={}){
  if(!/^[a-f0-9]{16}$/.test(scope||'')||!/^BV[0-9A-Za-z]{10}$/.test(bvid||'')||!isExtendedVideoWrite(action))return null
  const exact=exactVideoAction({kind:VIDEO_ACTION_KIND[action],target,detail,commentText:action==='comment_meme'?'candidate':''})
  if(!exact||!exact.detail||typeof label!=='string'||!label.trim())return null
  const ref=createHash('sha256').update(JSON.stringify([scope,bvid,action,exact.target,exact.detail])).digest('hex')
  return {action,ref,target:exact.target,detail:exact.detail,label:label.replace(/[\u0000-\u001f\u007f]/g,' ').slice(0,180),...(Number.isSafeInteger(count)&&count>=0?{count}:{})}
}
export function extendedChoices(evidence,action){
  return (Array.isArray(evidence?.extendedWrites)?evidence.extendedWrites:[]).filter(x=>x?.action===action).map(({ref,label,count})=>({ref,label,...(count!==undefined?{count}:{})}))
}
export function extendedBinding(evidence,action,ref){
  return (Array.isArray(evidence?.extendedWrites)?evidence.extendedWrites:[]).find(x=>x?.action===action&&x.ref===ref)||null
}

/** Original account-bound reads and local exact bytes; no permission granted. */
// Let context retrieve a bounded sample beyond the normal balanced page.
// This ranks availability only. No lexical match authorizes a send.
function relatedStickers(folder,context,works){
  const items=listCommentMemes(folder,{limit:1200,allowLarge:true})
  const text=context.normalize('NFKC').toLowerCase()
  const ranked=[]
  for(const name of items.names){
    const match=/^自主收集\/(.+)-BV[a-zA-Z0-9]{10}-([0-9a-f]{28})$/.exec(name)
    const work=works.get(name)
    const cue=((match?.[1]||name.split('/').join(' '))+' '+(work?.caption||'')).normalize('NFKC').toLowerCase()
    const letters=Array.from(cue)
    const pairs=new Set(letters.slice(1).map((c,i)=>letters[i]+c).filter(x=>x.trim()===x))
    const score=[...pairs].filter(pair=>text.includes(pair)).length
    if(score||work)ranked.push({name,score,own:Boolean(work)})
  }
  return ranked.sort((a,b)=>b.score-a.score||Number(b.own)-Number(a.own)).slice(0,8).map(x=>x.name)
}
export async function collectExtendedVideoWrites({published=()=>[],scope,bvid,uid,config={},folder,title='',description='',read,isCurrent}={}){
  const extendedWrites=[]
  let memeStrategy=''
  const current=()=>typeof isCurrent==='function'&&isCurrent()===true
  const add=(action,target,detail,label,count)=>{const c=extendedWriteCandidate({scope,bvid,action,target,detail,label,count});if(c)extendedWrites.push(c)}
  if(config.agentFollowEnabled===true&&current())try{
    const r=await read('bili_creator_relation_status',{bvid})
    const h=r?.followHistory,owner=String(r?.creatorUidStr||(Number.isSafeInteger(r?.creatorUid)?r.creatorUid:''))
    if(current()&&r?.ok===true&&String(r.accountUid)===uid&&r.bvid===bvid&&r.followCurrent==='following'&&h?.recordedByPlugin===true&&h.origin==='autonomous'&&h.lastConfirmedAction==='follow'&&r.unfollowOpportunity===true)
      add('unfollow_creator',owner,{type:'unfollow',followedAt:h.followedAt},'已核实此前自主关注的当前作者，可自行考虑是否继续关注')
  }catch{}
  if(config.autoFavoriteDelete===true&&current())try{
    const r=await read('bili_fish_created_folders',{})
    if(current()&&r?.ok===true&&String(r.accountUid)===uid)for(const f of r.folders||[])if(f.origin==='autonomous')
      add('delete_folder',String(f.fidStr||(Number.isSafeInteger(f.fid)?f.fid:'')),{type:'folder',title:f.title,createdDay:f.createdDay},f.title,f.count)
  }catch{}
  if(config.autoComment===true&&config.commentMemesEnabled===true&&Number(config.commentMemesPerDay)>0&&Number(config.commentMemesPerRound)>0&&current()){
    const inventory=listCommentMemes(folder,{limit:45,balanced:true})
    let found
    try{found=await read('bili_comment_meme_search',{query:title+' '+description,limit:12})}catch{}
    if(current()&&config.commentMemesEnabled===true){
      let works=new Map(),related=[]
      try{
        works=new Map(published().map(x=>[x.name,x]))
        related=relatedStickers(folder,title+' '+description,works)
      }catch{}
      const names=[...new Set([...related,...(found?.ok===true&&Array.isArray(found.matches)?found.matches.map(x=>x.name):[]),...(inventory?.ok===true?inventory.names:[])])].slice(0,57)
      const seenImages=new Set()
      for(const name of names)try{
        const file=getCommentMemePreview(folder,name)
        if(!file)continue
        const bytes=readFileSync(file.location)
        if(!bytes.length||bytes.length>8*1024*1024)continue
        const sha256=createHash('sha256').update(bytes).digest('hex'),work=works.get(name)
        if(seenImages.has(sha256))continue
        seenImages.add(sha256)
        const label=work?.digest===sha256?['自己做的表情',work.label,work.caption].filter(Boolean).join(' · '):name
        add('comment_meme',bvid,{type:'meme',name,sha256},label)
      }catch{}
      memeStrategy=buildNativeCommentMemePrompt(config.commentMemePrompt)
    }
  }
  return current()?{extendedWrites,memeStrategy}:{extendedWrites:[],memeStrategy:''}
}
