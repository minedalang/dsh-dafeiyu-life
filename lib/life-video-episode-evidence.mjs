import {verifyEpisodeVideoVisual,freshVideoReplayId,freshVideoExperienceObservationId} from './life-episode-video-visual.mjs'
/** Only trusted completed read-only TODO receipts may seed a Life video episode. */
const BV=/^BV[0-9A-Za-z]{10}$/
const clean=x=>String(x??'').replace(/[\u0000-\u001f\u007f]/g,' ').trim().slice(0,85)
export function verifiedCompletedVideoTodo(task,completed){
  if(task?.type!=='watch_video'||!BV.test(String(task.bvid||''))||
    completed?.ok!==true||completed?.item?.status!=='done'||
    completed.item.type!=='watch_video'||completed.item.bvid!==task.bvid||
    completed.item.id!==task.id||!Number.isSafeInteger(completed.item.completedAt)||
    completed.item.completedAt<=0||completed?.result?.ok!==true||
    completed.result.data?.ok!==true||completed.result.data.bvid!==task.bvid)
    return null
  let info=completed.result.data.info
  if(typeof info==='string'){try{info=JSON.parse(info)}catch{return null}}
  if(info?.data&&typeof info.data==='object')info=info.data
  if(info?.bvid!==task.bvid||!clean(info.title))return null
  return {ok:true,bvid:task.bvid,title:clean(info.title),completedAt:completed.item.completedAt}
}

/** Settle the depth already selected by Life. A skim stays a legitimate read;
 * a requested visual observation must carry actual frames, not metadata only.
 * Retain partial read data for the caller and the original bounded retry path. */
export function settleVideoTodoRead(result,bvid,depth){
  if(result?.ok!==true)return {ok:false,error:result?.reason||result?.error||'查看视频失败',data:result}
  if(['standard','deep'].includes(depth)){
    const proof=verifyEpisodeVideoVisual({result,bvid,depth})
    if(!proof)return {ok:false,error:result.visualOutcome?.code||'visual-evidence-unverified',data:result}
    return {ok:true,summary:`已核验 ${result.info?.title||bvid} 的${proof.frameCount}个采样时刻画面。`,data:result}
  }
  return {ok:true,summary:`已读取 ${result.info?.title||bvid} 的详情、可用字幕与评论材料。`,data:result}
}

/** The plan episode uses the exact fresh observation, never a cached copy or
 * a nearby gallery with the same BV. The usual Episode writer still validates. */
export function completedVideoTodoVisual(task,completed,scope){
  if(!verifiedCompletedVideoTodo(task,completed))return null
  const result=completed.result.data,receipt=result.observationReceipt
  if(!scope||receipt?.accountTag!==scope||receipt.bvid!==task.bvid||receipt.kind!=='fresh'||result.visual?.status!=='analyzed')return null
  const proof=verifyEpisodeVideoVisual({result,bvid:task.bvid,depth:result.viewDepth})
  if(!proof)return null
  const gallery=freshVideoReplayId(result,task.bvid,scope)
  const observationId=freshVideoExperienceObservationId(result,task.bvid,scope)
  return {...proof,...(gallery?{visualGalleryId:gallery}:{}),...(observationId?{observationId}:{})}
}
