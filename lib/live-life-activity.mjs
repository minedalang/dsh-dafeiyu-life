/** Ephemeral, verified *in-flight* activity for the Life management page.
 * No UID, private DM text, prompt, file path, or inferred video contents are stored.
 * This is process-local: after restart, previously running actions are NOT claimed active.
 */
import {videoObservationOutcome} from './video-visual-failure.mjs'
const validBvid=value=>/^BV[0-9A-Za-z]{10}$/.test(String(value||''))
const TYPES=Object.freeze({
  video:{title:'正在探索 B站视频',detail:'视频 Agent 已启动；不代表看完或理解画面'},
  'video-observe':{title:'正在看视频画面',detail:'已开始读取画面；等待实际视觉模型回执，未证实已理解'},
  'video-observe-debug':{title:'主人正在测试视频画面',detail:'手动只读验收，不是鱼鱼的自主生活行动；正在等待画面与模型回执'},
  dm:{title:'正在考虑一条私信回复',detail:'已进入当前账号的私信决策；未确认发送'},
  comment:{title:'正在考虑评论回复',detail:'已进入当前账号的评论决策；未确认发表'},
  life:{title:'正在考虑接下来做什么',detail:'Life Planner 已开始；鱼鱼可以选择休息'},
})
export function createLiveLifeActivity({now=Date.now,onChange=()=>{}}={}){
  const active=new Map();const inFlight=new Map();const completed=[];let seq=0
  function start(kind,scope,{maxAgeMs=3600_000,bvid=''}={}){
    if(!Object.hasOwn(TYPES,kind)||typeof scope!=='string'||!scope)return ()=>{}
    const token=++seq
    inFlight.set(token,{since:now(),cancelRequestedAt:null,cancelReason:''})
    const age=Math.max(1000,Math.min(3600_000,maxAgeMs));
    active.set(token,{kind,scope,since:now(),expires:now()+age,
      ...(kind.startsWith('video')&&validBvid(bvid)?{bvid:String(bvid)}:{})});try{onChange()}catch{}
    // One expiry event, not a periodic poll. A stale in-flight action is never
    // falsely recorded as a completed action.
    const expiry=setTimeout(()=>{if(active.delete(token))try{onChange()}catch{}},age+50);expiry.unref?.()
    let stopped=false,completedRow=null
    const stop=()=>{if(!stopped){stopped=true;clearTimeout(expiry);inFlight.delete(token)
      const row=active.get(token),ended=now()
      if(!row){try{onChange()}catch{};return}
      active.delete(token)
      if(row.expires<=ended){try{onChange()}catch{};return}
      if(kind!=='comment')completed.push(completedRow={scope,at:new Date(ended).toISOString(),kind,...(['video-observe','video-observe-debug'].includes(kind)&&validBvid(bvid)?{bvid}:{}),text:({'video':'视频探索进程已结束（不代表已观看）','video-observe':'视频画面观察阶段已结束（是否理解以视觉回执为准）','video-observe-debug':'主人视频感知试运行已结束（非 Life 自主行动，是否理解以回执为准）',dm:'私信决策已结束（未核实发送）',comment:'评论决策已结束（未核实发表）',life:'一次 Life 决策已结束'})[kind]});if(completed.length>30)completed.splice(0,completed.length-30);try{onChange()}catch{}}}
    // Attach an actual execution result to this operation only. A phase end
    // alone is not an observation. No raw model text is retained here.
    stop.recordObservation=visual=>{
      if(!completedRow||!completed.includes(completedRow)||!completedRow.bvid||completedRow.visualOutcome)return false
      completedRow.visualOutcome=videoObservationOutcome(visual);try{onChange()}catch{};return true
    }
    stop.recordUnverified=()=>{
      if(!completedRow||!completed.includes(completedRow)||completedRow.visualOutcome?.code!=='awaiting-evidence')return false
      completedRow.visualOutcome={status:'failed',stage:'evidence',code:'visual-evidence-unverified'};try{onChange()}catch{};return true
    }
    stop.recordVerified=()=>{
      if(!completedRow||!completed.includes(completedRow)||completedRow.visualOutcome?.code!=='awaiting-evidence')return false
      completedRow.visualOutcome={...completedRow.visualOutcome,code:'visual-evidence-verified'};try{onChange()}catch{};return true
    }
    // Only a host-admitted, current observation may bind its exact temporary
    // captures. These are NOT gallery evidence or a memory attachment.
    stop.recordCaptures=captures=>{
      if(!completedRow||!completed.includes(completedRow)||!completedRow.bvid||!completedRow.visualOutcome||completedRow.visualCaptures)return false
      const rows=(Array.isArray(captures)?captures:[]).filter(c=>c&&Number.isSafeInteger(c.createdAt)&&c.createdAt<=now()&&now()-c.createdAt<30*60_000&&Array.isArray(c.images))
      if(!rows.length)return false
      completedRow.visualCaptures=rows;try{onChange()}catch{};return true
    }
    // A gallery is published after the observation stage settles. Only the
    // original operation's closure can bind its successful save receipt.
    stop.recordGallery=result=>{
      if(!completedRow||!completed.includes(completedRow)||!completedRow.bvid||completedRow.visualGalleryId||result?.ok!==true||!(/^[a-f0-9]{32}$/).test(String(result.id||'')))return false
      completedRow.visualGalleryId=result.id;try{onChange()}catch{};return true
    }
    return stop
  }
  function snapshot(scope){
    // Fail closed on identity errors; never expose another account's activity.
    const valid=typeof scope==='string'&&scope.length>0,ts=now()
    for(const [id,row] of active){if(row.expires<=ts)active.delete(id)}
    const rows=valid?[...active.entries()].map(([id,row])=>({id,row})).filter(({row})=>row.scope===scope).sort((a,b)=>b.row.since-a.row.since).map(({id,row})=>({kind:row.kind,title:TYPES[row.kind].title,detail:TYPES[row.kind].detail,since:new Date(row.since).toISOString(),
      ...(inFlight.get(id)?.cancelRequestedAt!=null?{stopRequested:true}:{ }),
      ...(validBvid(row.bvid)?{bvid:row.bvid,videoUrl:'https://www.bilibili.com/video/'+row.bvid}:{})})):[]
    const scoped=valid?completed.filter(row=>row.scope===scope&&Date.parse(row.at)>ts-48*3600_000):[]
    const summary=scoped.map(({at,kind,text,visualOutcome})=>({at,kind,text,visualOutcome}))
    const history=scoped.slice(-8).map(({scope:_scope,visualCaptures,...publicRow})=>({...publicRow,...(visualCaptures?.some(c=>ts-c.createdAt<30*60_000)?{visualCaptures:visualCaptures.filter(c=>ts-c.createdAt<30*60_000)}:{})}))
    return {ok:true,live:rows.length>0,active:rows,summary,recent:history,verified:'process-in-flight-only',accountReady:valid}
  }
  function allowsCapture(scope,id,file){
    if(typeof scope!=='string'||!scope)return false
    return completed.some(row=>row.scope===scope&&row.visualCaptures?.some(c=>c.id===id&&now()-c.createdAt<30*60_000&&c.images.some(i=>i.file===file)))
  }
  function requestStopAll(reason='master-paused'){
    const at=now();let requested=0
    for(const operation of inFlight.values()){
      if(operation.cancelRequestedAt===null){operation.cancelRequestedAt=at;operation.cancelReason=String(reason||'requested').slice(0,80);requested++}
    }
    if(requested)try{onChange()}catch{}
    return requested
  }
  function activeDetails(){
    let cancelRequested=0
    for(const operation of inFlight.values())if(operation.cancelRequestedAt!==null)cancelRequested++
    return [{label:'仍在运行',active:inFlight.size},{label:'已请求停止',active:cancelRequested}]
  }
  return {start,snapshot,allowsCapture,requestStopAll,activeDetails,activeCount:()=>inFlight.size}
}
