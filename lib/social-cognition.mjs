/** dev.5: social intentions are evidence, never authority. No raw stranger text/UID is persisted. */
import {createAutomaticSessionScope} from './session-integration-policy.mjs'
import {createHash} from 'node:crypto'
import {existsSync,lstatSync,mkdirSync,readFileSync,renameSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {normalizeFriendDirectory} from './friend-directory.mjs'
import {parseSafeVideoTopics,unsafeVideoInspiration} from './video-topics.mjs'

const FILE='social-cognition.json', SIZE=240_000, LIMIT=350, DAY=86_400_000
const ID=/^[1-9]\d{0,18}$/, BV=/^BV[0-9A-Za-z]{10}$/, ACCOUNT=/^[a-f0-9]{16}$/
const invitationId=row=>digest('friend-invitation:'+row.key).slice(0,24)
const short=(x,n=90)=>String(x??'').replace(/[\x00-\x1f<>`{}\\]/g,' ').replace(/\s+/g,' ').trim().slice(0,n)
const digest=x=>createHash('sha256').update(String(x)).digest('hex').slice(0,32)
const initial=()=>({version:1,items:[],lastReviewAt:0})
function read(home){const file=join(home,FILE);if(!existsSync(file))return initial();const st=lstatSync(file)
  if(!st.isFile()||st.isSymbolicLink()||st.size>SIZE)throw Error('社会意愿记录文件不安全')
  const d=JSON.parse(readFileSync(file,'utf8'));if(d?.version!==1||!Array.isArray(d.items))throw Error('社会意愿记录格式异常')
  return {version:1,items:d.items.slice(-LIMIT),lastReviewAt:Number(d.lastReviewAt)||0}}
function save(home,d){mkdirSync(home,{recursive:true});const file=join(home,FILE)
  if(existsSync(file)&&lstatSync(file).isSymbolicLink())throw Error('拒绝覆盖社会意愿符号链接')
  d.items=d.items.slice(-LIMIT);const tmp=file+'.'+process.pid+'.'+Math.random().toString(16).slice(2)+'.tmp'
  writeFileSync(tmp,JSON.stringify(d,null,2)+'\n',{mode:0o600});renameSync(tmp,file)}
export function parseFriendWatchInvitation(text,{bvid='',source='dm'}={}){
  const s=short(text,480)
  // Mere sharing of a BV or a preference is not an invitation to inspect a video.
  if(!/(?:有空|有时间|闲了|什么时候|哪天|抽空|可以|能不能|想让你|希望你|帮我).{0,28}(?:看看|看一下|看一眼|了解|浏览|瞧瞧)|(?:看看|看一下|瞧瞧).{0,24}(?:这个|这条|视频|BV)/.test(s))return ''
  if(/(?:不要|别|取消|停止).{0,12}(?:看|浏览|查看)/.test(s))return ''
  const fromText=s.match(/BV[0-9A-Za-z]{10}/)?.[0]||''
  // In a public @, "this video" means the platform verified video, not a BV injected into text.
  if(source==='comment')return BV.test(bvid)?bvid:''
  return BV.test(fromText)?fromText:''
}
export function createSocialCognition({dataDir,getConfig=()=>({}),getAccountTag=()=>'',getAccountGeneration=()=>0,inspectVideo=async()=>({ok:false}),automaticSession=createAutomaticSessionScope(),now=Date.now,logger=console}={}){
  if(!dataDir)throw TypeError('dataDir required')
  let busy=false
  const expire=d=>{for(const x of d.items)if(x.status==='candidate'&&x.expiresAt<=now())x.status='expired'}
  function trusted(uid,cfg){try{return JSON.parse(normalizeFriendDirectory(cfg.friendDirectory||'[]')).find(x=>x.uid===uid)}catch{return null}}
  function prepareObservation({uid,text,source='dm',eventId='',timestampMs=now(),bvid=''}={}){
    const cfg=getConfig(),actor=String(uid||''),ts=Number(timestampMs)
    if(!ID.test(actor)||!['dm','comment'].includes(source)||!short(eventId,150))return null
    if(!Number.isSafeInteger(ts)||ts>now()+60000||ts<now()-DAY||String(cfg.dmOwnerUid||'')===actor)return null
    const f=trusted(actor,cfg),kind=f?'friend-invitation':'stranger-inspiration'
    if(kind==='stranger-inspiration'&&(source!=='dm'||cfg.strangerInspirationEnabled!==true))return null
    if(kind==='friend-invitation'&&(cfg.socialInvitationEnabled!==true||(source==='comment'&&f.atInvite!==true)))return null
    const target=kind==='friend-invitation'?parseFriendWatchInvitation(text,{source,bvid}):''
    const wish=kind==='stranger-inspiration'?parseSafeVideoTopics(text):null
    if(kind==='friend-invitation'&&!target)return null
    if(kind==='stranger-inspiration'&&(!wish?.topics?.length||unsafeVideoInspiration(text)))return null
    const row={key:digest(source+':'+actor+':'+short(eventId,150)),kind,status:'candidate',at:ts,expiresAt:ts+(kind==='stranger-inspiration'?7:14)*DAY,source}
    if(kind==='friend-invitation'){
      const accountTag=getAccountTag();if(!ACCOUNT.test(accountTag))return null
      row.accountTag=accountTag;row.key=digest(accountTag+':'+row.key);row.uid=actor;row.bvid=target
    }else{row.from=digest(actor);row.topics=wish.topics.slice(0,3)}
    return row
  }
  function recordPrepared(row){
    if(!row||!['friend-invitation','stranger-inspiration'].includes(row.kind)||!['dm','comment'].includes(row.source)||!/^[a-f0-9]{32}$/.test(String(row.key||'')))return {ok:false,reason:'invalid-prepared'}
    const d=read(dataDir);expire(d)
    if(d.items.some(x=>x.key===row.key))return {ok:true,skipped:'duplicate'}
    // Read-only curiosity may be deduplicated by source evidence, but must
    // not silently stop considering a person's ideas after two encounters.
    if(row.kind==='friend-invitation'&&d.items.some(x=>x.kind===row.kind&&x.accountTag===row.accountTag&&x.uid===row.uid&&x.bvid===row.bvid&&x.status==='candidate'))return {ok:true,skipped:'already-invited'}
    d.items.push({...row});save(dataDir,d);return {ok:true,created:true,kind:row.kind}
  }
  function observe(input={}){const prepared=prepareObservation(input);if(prepared)return recordPrepared(prepared)
    const cfg=getConfig(),uid=String(input?.uid||'');if(!ID.test(uid))return {ok:false,reason:'invalid-evidence'}
    const isFriend=!!trusted(uid,cfg)
    if(isFriend&&cfg.socialInvitationEnabled===true)return {ok:true,skipped:'not-a-watch-invitation'}
    if(!isFriend&&cfg.strangerInspirationEnabled===true&&input?.source==='dm')return {ok:true,skipped:'not-a-safe-inspiration'}
    return {ok:true,skipped:'not-eligible'}
  }
  function inspirationKeywords(){const d=read(dataDir),topics=[];for(const x of d.items){if(x.kind==='stranger-inspiration'&&x.status==='candidate'&&x.expiresAt>now())for(const t of x.topics||[])if(!topics.includes(t))topics.push(t)}
    return topics.slice(0,2)}
  const sameAccount=(row,tag)=>row.kind==='friend-invitation'&&ACCOUNT.test(tag)&&row.accountTag===tag
  const allowed=(row,cfg)=>{
    const f=trusted(row.uid,cfg)
    return cfg.masterEnabled===true&&cfg.socialInvitationEnabled===true&&!!f&&
      String(cfg.dmOwnerUid||'')!==row.uid&&BV.test(row.bvid)&&
      (row.source==='dm'||(row.source==='comment'&&f.atInvite===true))
  }
  const eligible=(row,cfg,tag)=>sameAccount(row,tag)&&allowed(row,cfg)&&row.status==='candidate'&&
    row.expiresAt>now()&&(!row.nextAt||row.nextAt<=now())
  function status(){const d=read(dataDir);expire(d);const tag=getAccountTag();return {ok:true,items:d.items.filter(x=>x.kind!=='friend-invitation'||!x.accountTag||sameAccount(x,tag)).slice(-75).reverse().map(x=>({...x,from:undefined,key:undefined})),lastReviewAt:d.lastReviewAt,inspirations:inspirationKeywords()}}
  // The original invitation ledger is the only claim/receipt owner. The
  // ordinary Life model sees no sender, private message or account identity.
  function candidates({preview=false}={}){
    const cfg=getConfig(),tag=getAccountTag(),d=read(dataDir)
    if(cfg.masterEnabled!==true||cfg.socialInvitationEnabled!==true||(!preview&&(cfg.socialInvitationAutoInspectEnabled!==true||cfg.autonomousPlannerEnabled!==true||cfg.lifeAgentMode!=='active'))||now()-d.lastReviewAt<4*3_600_000)return []
    if(!preview&&(!automaticSession.current()||!automaticSession.isCurrent(automaticSession.capture())))return []
    return d.items.filter(x=>eligible(x,cfg,tag)).sort((a,b)=>b.at-a.at)
  }
  function listInvitations(){return candidates().map(row=>({id:invitationId(row),source:'friend-watch-invitation',bvid:row.bvid,at:new Date(row.at).toISOString(),eligible:true,subjective:false}))}
  function decideInvitation(id,action){
    if(!['skip','defer','dismiss'].includes(action)||!candidates().some(x=>invitationId(x)===id))return {ok:false,reason:'invitation-unavailable'}
    const d=read(dataDir),row=d.items.find(x=>sameAccount(x,getAccountTag())&&invitationId(x)===id)
    if(!row||!eligible(row,getConfig(),getAccountTag()))return {ok:false,reason:'invitation-unavailable'}
    // Reuse the ordinary Life opportunity defer/skip intervals, not a mood gate.
    if(action==='dismiss')row.status='dismissed'
    else row.nextAt=now()+(action==='defer'?2:1)*DAY
    save(dataDir,d);return {ok:true}
  }
  function invitationReceipt(id){
    const cfg=getConfig(),tag=getAccountTag(),row=read(dataDir).items.find(x=>sameAccount(x,tag)&&invitationId(x)===id)
    if(!row||!allowed(row,cfg)||cfg.socialInvitationAutoInspectEnabled!==true||cfg.autonomousPlannerEnabled!==true||cfg.lifeAgentMode!=='active'||row.status!=='inspected-metadata'||!row.result||!Number.isSafeInteger(row.inspectAt))return null
    return {id,accountTag:tag,bvid:row.bvid,title:row.result,at:row.inspectAt}
  }
  async function readInvitation(id,bvid,isCurrent=()=>false){
    return automaticSession.dispatch(async()=>{
      if(busy||isCurrent()!==true)return {ok:false,code:'life-read-scope-changed'}
      const tag=getAccountTag(),generation=getAccountGeneration(),pick=candidates().find(x=>invitationId(x)===id&&x.bvid===bvid)
      if(!pick)return {ok:false,code:'invitation-unavailable'}
      const d=read(dataDir),row=d.items.find(x=>x.key===pick.key&&sameAccount(x,tag))
      const current=()=>automaticSession.current()&&isCurrent()===true&&tag===getAccountTag()&&generation===getAccountGeneration()&&
        getConfig().socialInvitationAutoInspectEnabled===true&&getConfig().autonomousPlannerEnabled===true&&getConfig().lifeAgentMode==='active'&&allowed(pick,getConfig())&&pick.expiresAt>now()
      if(!row||!current()||!eligible(row,getConfig(),tag))return {ok:false,code:'life-read-scope-changed'}
      busy=true
      try{
        row.status='inspecting';row.inspectAt=now();d.lastReviewAt=now();save(dataDir,d)
        let r;try{r=await inspectVideo(bvid,current)}catch{r={ok:false,code:'metadata-api-error'}}
        const latest=read(dataDir),live=latest.items.find(x=>x.key===pick.key&&sameAccount(x,tag)&&x.status==='inspecting'&&x.inspectAt===row.inspectAt)
        if(!live)return {ok:false,code:'invitation-receipt-unavailable'}
        const verified=r?.ok===true&&r.bvid===bvid&&typeof r.title==='string'&&!!short(r.title,100)
        if(verified){live.status='inspected-metadata';live.result=short(r.title,100)}
        else if(!current()){live.status='candidate';delete live.inspectAt}
        else{live.status='inspect-failed';live.result='公开资料读取未核验'}
        save(dataDir,latest)
        if(!current())return {ok:false,code:'life-read-scope-changed'}
        return verified?{...r,title:live.result}:{ok:false,code:r?.code||'metadata-response-invalid'}
      }finally{busy=false}
    },()=>({ok:false,code:'life-read-scope-changed'}))
  }
  // Legacy diagnostic API stays local; a timer/caller cannot grant a read.
  async function tick({dryRun=false}={}){
    const cfg=getConfig()
    if(cfg.masterEnabled!==true||cfg.socialInvitationEnabled!==true)return {ok:true,skipped:'disabled'}
    if(!dryRun){if(cfg.socialInvitationAutoInspectEnabled!==true)return {ok:true,skipped:'manual-only'};return {ok:true,skipped:'unified-life-only'}}
    const pick=candidates({preview:true})[0]
    if(!pick)return {ok:true,skipped:now()-read(dataDir).lastReviewAt<4*3_600_000?'cooldown':'no-candidates'}
    return {ok:true,candidate:{bvid:pick.bvid,uid:pick.uid},decision:'unified-life-only'}
  }
  return {observe,prepareObservation,recordPrepared,inspirationKeywords,status,tick,listInvitations,decideInvitation,readInvitation,invitationReceipt}
}
