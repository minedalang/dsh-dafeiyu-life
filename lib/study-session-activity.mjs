// Volatile management projection only. Never import chat, external descriptions,
// model guesses, gallery handles or query strings into the study ledger.
import {randomUUID} from 'node:crypto'
import {freshVideoReplayId} from './life-episode-video-visual.mjs'

export function videoActivity(value,bvid,account){
  if(value?.ok!==true||!account||typeof bvid!=='string'||value.bvid!==bvid)return {state:'unconfirmed'}
  const r=Object.getOwnPropertyDescriptor(value,'observationReceipt')
  const proof=r?.enumerable===false&&r.value?.accountTag===account&&r.value?.bvid===bvid?r.value:null
  const visual=proof&&['fresh','cached'].includes(proof.kind)&&['global','focus','partial'].includes(proof.phase)&&proof.frameTimesMs?.length
  const state=visual?(proof.kind==='cached'?'cached':proof.phase==='partial'?'partial':'seen'):
    value.visualOutcome?.code==='vision-native-runtime-busy'?'busy':
    value.visualOutcome?'unavailable':value.viewDepth==='skim'?'skim':'unconfirmed'
  const speech=value.speechAttempt?.status
  const reason=Object.getOwnPropertyDescriptor(value,'visionOccupied')
  const occupied=state==='busy'&&reason?.enumerable===false&&['视觉推理','视觉资源准备或验收','视觉子进程退出',
    '资源移除','向量模型维护','向量模型安装','运行时准备','向量模型启动'].includes(reason.value)?reason.value:''
  return {state,occupied,replay:Boolean(visual&&freshVideoReplayId(value,bvid,account)),
    speech:['official-subtitles','asr-success'].includes(speech)?speech:''}
}

export function createStudyActivity(now=Date.now,onChange=()=>{}){
  const notify=()=>{try{onChange()}catch{}}
  let revision='',rows=[],sequence=0
  const operations=new Map()
  const receipts=new WeakMap()
  function begin(identity,kind,bvid){
    if(!identity)return null
    if(revision!==identity){revision=identity;rows=[]}
    const row={kind,at:now(),state:'running',...(kind==='video'&&typeof bvid==='string'&&/^BV[0-9A-Za-z]{10}$/.test(bvid)?{bvid}:{})}
    rows=[row,...rows].slice(0,12)
    return row
  }
  function snapshot(identity){
    return identity&&identity===revision?rows.map(x=>({...x})):[]
  }
  async function track({name,bvid,account,current,identity,link},execute){
    let row
    const search=name==='bili_search'
    try{if(current())row=begin(identity(),search?'search':'video',bvid)}catch{}
    const operationId=++sequence
    const operation={since:now(),cancelRequestedAt:null,cancelReason:''}
    operations.set(operationId,operation)
    if(row)notify()
    let value
    try{
      value=await execute()
      return value
    }finally{
      operations.delete(operationId)
      // Diagnostics cannot change a tool result or re-run a read.
      if(row)try{
        if(operation.cancelRequestedAt!==null||!current()||identity()!==revision)rows=rows.filter(x=>x!==row)
        else if(search){
          const data=typeof value==='string'?JSON.parse(value):value
          row.state=data?.ok!==false&&Array.isArray(data?.videos)?(data.videos.length?'found':'empty'):'unconfirmed'
        }else{
          Object.assign(row,videoActivity(value,bvid,account))
          if(link&&value?.ok){
            try{const receipt=link(value);if(receipt?.ok)row.id=receipt.id}catch{}
          }
          if(row.replay){
            row.token=randomUUID()
            receipts.set(row,{id:freshVideoReplayId(value,bvid,account),bvid,account})
          }
        }
      }catch{row.state='unconfirmed'}
      if(row)notify()
    }
  }
  function clearNotes(identity){
    if(identity===revision)rows=rows.filter(x=>x.kind!=='instant')
  }
  function suggestion(identity,result,args){
    if(result?.ok===true&&result.status==='instant'){
      const row=begin(identity,'instant')
      if(row){Object.assign(row,{title:args.title,detail:args.goal,state:'reported'});notify()}
      return
    }
    const row=begin(identity,'suggest')
    if(!row)return
    if(result?.ok===true&&Number.isSafeInteger(result.id))Object.assign(row,{state:result.status==='attached'?'attached':'pending',id:result.id})
    else row.state=result?.reason==='enable-study-inbox'?'disabled':'unconfirmed'
    notify()
  }
  function resolve(identity,token,account){
    if(!identity||identity!==revision||typeof token!=='string')return null
    const source=receipts.get(rows.find(x=>x.token===token))
    return source&&source.account===account?{...source}:null
  }
  function requestStopAll(reason='master-paused'){
    const at=now();let requested=0
    for(const operation of operations.values()){
      if(operation.cancelRequestedAt===null){operation.cancelRequestedAt=at;operation.cancelReason=String(reason||'requested').slice(0,80);requested++}
    }
    if(requested)notify()
    return requested
  }
  function activeDetails(){
    let cancelRequested=0
    for(const operation of operations.values())if(operation.cancelRequestedAt!==null)cancelRequested++
    return [{label:'仍在运行',active:operations.size},{label:'已请求停止',active:cancelRequested}]
  }
  return {track,snapshot,suggestion,resolve,clearNotes,requestStopAll,activeDetails,activeCount:()=>operations.size}
}
