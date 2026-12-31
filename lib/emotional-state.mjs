import {validEmotionImprint} from './life-general-experience.mjs'
import {canApplyEmotionUpdate,AUTONOMY_AUTHORITIES} from './life-autonomy-contract.mjs'
import {storageDataPath} from './storage-layout.mjs'
/** Persistent, bounded role-state for DaFeiYu. Stores only emotion labels and generic sources,
 * never private text or UID. Public comment previews are optional, short, and redacted;
 * private DM previews exist in memory only and vanish on restart.
 */
import {existsSync,lstatSync,mkdirSync,readFileSync,renameSync,writeFileSync} from 'node:fs'
import {join,dirname} from 'node:path'
import {withDurableFileLock} from './durable-file-lock.mjs'
const FILE='life-memory/emotional-state.json',MAX_BYTES=512*1024,MAX_HISTORY=100,MAX_APPLIED_KEYS=4000,HALF_LIFE_HOURS=18
const MOODS=new Set(['joyful','curious','warm','calm','tired','sad','irritated','neutral'])
const FEELINGS=[...MOODS].filter(m=>m!=='neutral')
const FAST_HOURS=3,SLOW_HOURS=72
const LABEL={joyful:'开心',curious:'好奇',warm:'温暖',calm:'平静',tired:'疲惫',sad:'低落',irritated:'烦躁',neutral:'平稳'}
const SOURCE=new Set(['dm','comment','life-reflection','social-reflection','main-session','video-model','owner-reset'])
// One closed set for storage, writes and portable backup validation.
export const isEmotionSource=value=>SOURCE.has(value)
const clamp=(n,a,b,d=a)=>Number.isFinite(Number(n))?Math.max(a,Math.min(b,Number(n))):d
const iso=t=>new Date(t).toISOString()
const blank=()=>({version:1,current:{mood:'neutral',intensity:0,valence:0,energy:56,curiosity:45,sociality:45,updatedAt:0},history:[],appliedEventKeys:[]})
const pathOf=dir=>storageDataPath(dir,...FILE.split('/'))
const safePreviewText=(value)=>{
 const raw=String(value??'').replace(/[\u0000-\u001f\u007f]/g,' ').replace(/\s+/g,' ').trim()
 if(!raw)return ''
 // Do not put credentials, contacts, or private-looking text into a portable emotion backup.
 if(/(?:密码|口令|验证码|手机号|身份证|私信内容|私密|住址|家庭地址|QQ号|微信号|邮箱|cookie|token|secret|api.?key|bearer)/i.test(raw))return '[涉及私密内容，已隐藏]'
 return [...raw.replace(/https?:\/\/\S+/gi,'[链接]').replace(/[1-9]\d{5,}/g,'[数字已隐藏]')].slice(0,60).join('')
}
const safeExchange=(x)=>{
 if(!x||typeof x!=='object')return null
 const incoming=safePreviewText(x.incoming),generated=safePreviewText(x.generated)
 return incoming||generated?{...(incoming?{incoming}:{}),...(generated?{generated}:{})}:null
}

// These values are captured when the event actually happens. Legacy 1–3 level
// event records remain visible, but must NOT be reverse-engineered into history.
const stateFields=['intensity','valence','energy','curiosity','sociality']
const boundedState=c=>Object.fromEntries(stateFields.map(k=>[k,Math.round(clamp(c[k],k==='valence'?-100:0,100,k==='energy'?56:k==='curiosity'||k==='sociality'?45:0))]))
const readState=r=>r?.state&&stateFields.every(k=>Number.isFinite(Number(r.state[k])))?boundedState(r.state):null
// v2 adds one source-free, bounded time anchor. No migration of old history
// into inferred feelings, and no polling: projection is purely read-only.
const finiteIn=(v,min,max)=>typeof v==='number'&&Number.isFinite(v)&&v>=min&&v<=max
// Only actual event snapshots are recorded. Optional v2 field, no historical backfill.
function validateLayerHistory(x){
 for(const row of x.history||[]){
  if(!row||!Object.hasOwn(row,'layerState'))continue
  const l=row.layerState
  if(x.version!==2||row.source==='owner-reset'||!l||typeof l!=='object'||Array.isArray(l)||Object.keys(l).length!==4||l.status!=='current'||
   !Number.isInteger(l.longTermMood)||!finiteIn(l.longTermMood,-100,100)||!Number.isInteger(l.shortTermValence)||!finiteIn(l.shortTermValence,-100,100)||
   !Array.isArray(l.feelings)||l.feelings.length>FEELINGS.length||new Set(l.feelings.map(f=>f?.mood)).size!==l.feelings.length||
   l.feelings.some(f=>!f||Object.keys(f).length!==2||!FEELINGS.includes(f.mood)||!Number.isInteger(f.intensity)||!finiteIn(f.intensity,1,100)))throw Error('情绪历史分层快照不合法')
 }
}
export function validateEmotionLayers(x){
 validateLayerHistory(x)
 if(x?.version===1){if(Object.hasOwn(x,'layers'))throw Error('旧情绪文件含未知分层字段');return}
 const l=x?.layers
 if(x?.version!==2||!Object.hasOwn(x,'layers'))throw Error('情绪分层版本不兼容')
 if(l===null)return
 if(!l||typeof l!=='object'||Array.isArray(l)||Object.keys(l).length!==4||
  !Number.isSafeInteger(l.at)||l.at<0||!finiteIn(l.fast,-100,100)||!finiteIn(l.mood,-100,100)||
  !l.feelings||typeof l.feelings!=='object'||Array.isArray(l.feelings)||Object.keys(l.feelings).length!==FEELINGS.length||
  !FEELINGS.every(k=>Object.hasOwn(l.feelings,k)&&finiteIn(l.feelings[k],0,100)))throw Error('情绪分层数值或结构不合法')
}
const emptyLayers=at=>({at,fast:0,mood:0,feelings:Object.fromEntries(FEELINGS.map(k=>[k,0]))})
function projectLayers(l,now){
 if(!l)return null
 const at=Math.max(l.at,now),h=(at-l.at)/3600000
 const a=Math.LN2/FAST_HOURS,b=Math.LN2/SLOW_HOURS,f=Math.exp(-a*h),m=Math.exp(-b*h)
 return {at,fast:l.fast*f,mood:clamp(l.mood*m+b*l.fast*(f-m)/(b-a),-100,100,0),
  feelings:Object.fromEntries(FEELINGS.map(k=>[k,l.feelings[k]*f]))}
}
function layerSnapshot(l){
 if(!l)return {status:'uninitialized'}
 return {status:'current',longTermMood:Math.round(l.mood)||0,shortTermValence:Math.round(l.fast)||0,
  feelings:FEELINGS.map(mood=>({mood,intensity:Math.round(l.feelings[mood])})).filter(x=>x.intensity>0)}
}
// Additional feelings are an optional same-event observation, not extra events.
export function checkedAdditionalFeelings(rows,primary,maxStrength=3){
 if(rows===undefined)return []
 if(!Array.isArray(rows)||rows.length>FEELINGS.length-1)return null
 const seen=new Set([primary]),out=[]
 for(const row of rows){
  if(!row||typeof row!=='object'||Array.isArray(row)||Object.keys(row).length!==2||!FEELINGS.includes(row.mood)||seen.has(row.mood)||!Number.isInteger(row.intensity)||row.intensity<1||row.intensity>maxStrength)return null
  seen.add(row.mood);out.push({mood:row.mood,intensity:row.intensity})
 }
 return out.sort((a,b)=>FEELINGS.indexOf(a.mood)-FEELINGS.indexOf(b.mood))
}
// The same optional same-observation role signal is shared across Life scenes.
export function parseVideoFeelingSignal(m){
 if(!m||typeof m!=='object'||Array.isArray(m)||Object.keys(m).some(k=>!['mood','intensity','additional_feelings','emotion_imprint'].includes(k))||!validEmotionImprint(m.emotion_imprint))return null
 const imprint=m.emotion_imprint===undefined?{}:{emotionImprint:m.emotion_imprint}
 if(m.mood===undefined&&m.intensity===undefined&&m.additional_feelings===undefined&&m.emotion_imprint!==undefined)return imprint
 const additional=checkedAdditionalFeelings(m.additional_feelings,m.mood)
 return FEELINGS.includes(m.mood)&&Number.isInteger(m.intensity)&&m.intensity>=1&&m.intensity<=3&&additional!==null?
   {mood:m.mood,intensity:m.intensity,additionalFeelings:additional,...imprint}:null
}
const layerText=s=>s.layers.status==='current'?`独立长期心境正负度=${s.layers.longTermMood}（-100～100）；即时综合正负度=${s.layers.shortTermValence}；并存即时感受=${s.layers.feelings.map(x=>LABEL[x.mood]+' '+x.intensity+'/100').join('、')||'暂无明显感受'}。`:'尚未记录新的即时感受或长期心境，不推测当前心情。'
function read(dir){
 const file=pathOf(dir);let st;try{st=lstatSync(file)}catch(e){if(e.code==='ENOENT')return blank();throw e}
 if(!st.isFile()||st.isSymbolicLink()||st.size>MAX_BYTES)throw Error('情绪状态文件不安全或过大')
 const x=JSON.parse(readFileSync(file,'utf8'))
 if(![1,2].includes(x?.version)||!x.current||!Array.isArray(x.history))throw Error('情绪状态格式不兼容')
 validateEmotionLayers(x)
 for(const row of x.history)if(row&&Object.hasOwn(row,'additionalFeelings')&&(x.version!==2||!FEELINGS.includes(row.mood)||checkedAdditionalFeelings(row.additionalFeelings,row.mood)===null))throw Error('情绪历史多感受格式不合法')
 const c=x.current,history=x.history.slice(-MAX_HISTORY).filter(r=>r&&Number.isFinite(Number(r.at))&&MOODS.has(r.mood)&&isEmotionSource(r.source)).map(r=>({at:Number(r.at),mood:r.mood,intensity:clamp(r.intensity,1,3,1),source:r.source,...(r.additionalFeelings?.length?{additionalFeelings:checkedAdditionalFeelings(r.additionalFeelings,r.mood)}:{}),...(/^[a-f0-9]{32}$/.test(String(r.eventKey||''))?{eventKey:r.eventKey}:{}),...(readState(r)?{state:readState(r)}:{}),...(r.layerState?{layerState:r.layerState}:{}),...(r.source==='comment'&&safeExchange(r.preview)?{preview:safeExchange(r.preview)}:{}),...(r.source==='life-reflection'&&safePreviewText(r.summary)?{summary:safePreviewText(r.summary)}:{})}))
 if(Object.hasOwn(x,'appliedEventKeys')&&!Array.isArray(x.appliedEventKeys))throw Error('情绪幂等回执格式不兼容')
 const rawKeys=Array.isArray(x.appliedEventKeys)?x.appliedEventKeys:history.map(r=>r.eventKey).filter(Boolean)
 if(rawKeys.length>MAX_APPLIED_KEYS||rawKeys.some(k=>!/^[a-f0-9]{32}$/.test(String(k))))throw Error('情绪幂等回执格式不兼容')
 const appliedEventKeys=[...new Set([...rawKeys,...history.map(r=>r.eventKey).filter(Boolean)])].slice(-MAX_APPLIED_KEYS)
 return {version:x.version,...(x.version===2?{layers:x.layers}:{}),current:{mood:MOODS.has(c.mood)?c.mood:'neutral',intensity:clamp(c.intensity,0,100,0),valence:clamp(c.valence,-100,100,0),energy:clamp(c.energy,0,100,56),curiosity:clamp(c.curiosity,0,100,45),sociality:clamp(c.sociality,0,100,45),updatedAt:clamp(c.updatedAt,0,Number.MAX_SAFE_INTEGER,0)},history,appliedEventKeys}
}

export function assertEmotionStorageReadable(dir){read(dir)}
function save(dir,d){validateEmotionLayers(d);const file=pathOf(dir);mkdirSync(dirname(file),{recursive:true,mode:0o700});if(existsSync(file)&&lstatSync(file).isSymbolicLink())throw Error('情绪状态不能写入符号链接');const tmp=file+'.'+process.pid+'.'+Math.random().toString(16).slice(2)+'.tmp';const content=JSON.stringify({...d,history:d.history.slice(-MAX_HISTORY),appliedEventKeys:[...new Set(d.appliedEventKeys||[])].slice(-MAX_APPLIED_KEYS)})+'\n';if(Buffer.byteLength(content,'utf8')>MAX_BYTES)throw Error('情绪状态写入超过安全容量，保留原件');writeFileSync(tmp,content,{encoding:'utf8',mode:0o600});renameSync(tmp,file)}
function decayed(data,now){const d=structuredClone(data),c=d.current;if(d.version===2)d.layers=projectLayers(d.layers,now);if(!c.updatedAt)return d;const hours=Math.max(0,(now-c.updatedAt)/3600000),factor=Math.pow(.5,hours/HALF_LIFE_HOURS);c.intensity=Math.round(c.intensity*factor);for(const [key,base] of [['valence',0],['energy',56],['curiosity',45],['sociality',45]])c[key]=Math.round(base+(c[key]-base)*Math.pow(.5,hours/(HALF_LIFE_HOURS*2)));if(hours>=72||c.intensity<5){c.mood='neutral';c.intensity=0}return d}
// Emotion signals pull state toward a bounded mood-specific tendency instead of
// adding points until every positive dimension saturates at 100. This is a role
// simulation, not a percentage chance of agreeing or replying. No random noise.
const TARGET={
 joyful:{valence:72,energy:77,curiosity:58,sociality:73},
 curious:{valence:30,energy:66,curiosity:83,sociality:54},
 warm:{valence:52,energy:65,curiosity:53,sociality:81},
 calm:{valence:16,energy:54,curiosity:42,sociality:50},
 tired:{valence:-17,energy:27,curiosity:27,sociality:30},
 sad:{valence:-62,energy:29,curiosity:31,sociality:28},
 irritated:{valence:-53,energy:65,curiosity:34,sociality:20},
}
const approach=(current,target,weight)=>current+(target-current)*weight
export function createEmotionalState({dataDir,isEnabled=()=>true,now=Date.now}={}){
 if(!dataDir)throw TypeError('dataDir required')
 const privateDmPreview=new Map()
 const enabled=()=>{try{return isEnabled()!==false}catch{return true}}
 const snapshot=({includeHistory=true}={})=>{const d=decayed(read(dataDir),now()),c=d.current;return {ok:true,enabled:enabled(),mood:c.mood,label:LABEL[c.mood],intensity:c.intensity,valence:c.valence,energy:c.energy,curiosity:c.curiosity,sociality:c.sociality,layers:layerSnapshot(d.layers),updatedAt:c.updatedAt?iso(c.updatedAt):'',lastChange:d.history.length?iso(d.history[d.history.length-1].at):'',...(includeHistory?{history:d.history.slice(-24).reverse().map(x=>({at:iso(x.at),mood:x.mood,label:LABEL[x.mood],intensity:x.intensity,source:x.source,...(x.additionalFeelings?.length?{additionalFeelings:x.additionalFeelings}:{}),...(x.state?{state:x.state}:{}),...(x.layerState?{layerState:x.layerState}:{}),...(x.preview?{preview:x.preview}:{}),...(x.summary?{summary:x.summary}:{}),...(x.source==='dm'&&privateDmPreview.has(x.at)?{preview:privateDmPreview.get(x.at)}:{})}))}:{})}}
 const update=({mood,intensity=1,source='comment',summary='',eventKey='',additionalFeelings,authority=AUTONOMY_AUTHORITIES.state}={})=>{
  if(!canApplyEmotionUpdate({source,authority}))return {ok:false,skipped:'emotion-authority-denied'}
  if(!enabled())return {ok:true,skipped:'disabled'}
  if(!MOODS.has(mood)||mood==='neutral'||source==='owner-reset'||!isEmotionSource(source))return {ok:false,skipped:'invalid-or-neutral'}
  const additional=checkedAdditionalFeelings(additionalFeelings,mood);if(additional===null)return {ok:false,skipped:'invalid-additional-feelings'}
  if(eventKey!==''&&!/^[a-f0-9]{32}$/.test(String(eventKey)))return {ok:false,skipped:'invalid-event-key'}
  const file=pathOf(dataDir);mkdirSync(dirname(file),{recursive:true,mode:0o700})
  return withDurableFileLock(file+'.lock',()=>{
   const strength=Math.round(clamp(intensity,1,3,1)),t=now(),d=decayed(read(dataDir),t)
   if(eventKey&&d.appliedEventKeys.includes(eventKey)){const prior=d.history.find(x=>x.eventKey===eventKey);return {ok:true,duplicate:true,...(prior?{at:prior.at,mood:prior.mood,label:LABEL[prior.mood]}:{})}}
   const c=d.current,target=TARGET[mood],weight=.20+.105*strength
   d.version=2;const l=d.layers??emptyLayers(t);d.layers=l
   const signals=[{mood,intensity:strength},...additional].sort((a,b)=>FEELINGS.indexOf(a.mood)-FEELINGS.indexOf(b.mood))
   let total=0,weighted=0,maxStrength=0
   for(const signal of signals){const n=signal.intensity;l.feelings[signal.mood]=Math.max(l.feelings[signal.mood],n*27);total+=n;weighted+=TARGET[signal.mood].valence*n;maxStrength=Math.max(maxStrength,n)}
   l.fast=clamp(approach(l.fast,weighted/total,.20+.105*maxStrength),-100,100,0)
   c.valence=clamp(approach(c.valence,target.valence,weight),-100,100,0)
   c.energy=clamp(approach(c.energy,target.energy,weight),0,100,56)
   c.curiosity=clamp(approach(c.curiosity,target.curiosity,weight),0,100,45)
   c.sociality=clamp(approach(c.sociality,target.sociality,weight),0,100,45)
   c.mood=mood;c.intensity=Math.min(100,Math.max(c.intensity*.55,strength*27));c.updatedAt=t
   d.history.push({at:t,mood,intensity:strength,source,state:boundedState(c),layerState:layerSnapshot(l),...(additional.length?{additionalFeelings:additional}:{}),...(eventKey?{eventKey}:{}),...(source==='life-reflection'&&safePreviewText(summary)?{summary:safePreviewText(summary)}:{})});if(eventKey)d.appliedEventKeys=[...d.appliedEventKeys.filter(x=>x!==eventKey),eventKey].slice(-MAX_APPLIED_KEYS);save(dataDir,d)
   return {ok:true,at:t,mood,label:LABEL[mood],intensity:c.intensity}
  },{now,staleMs:5000})
 }
 // Called after a model response is already available: no additional model request.
 // An outbound generated reply is NOT a confirmed send receipt; the UI labels it accordingly.
 const attachContext=({at,source,incoming='',generated=''}={})=>{
  if(!Number.isFinite(at)||!['dm','comment'].includes(source))return {ok:false,skipped:'invalid'}
  const preview=safeExchange({incoming,generated});if(!preview)return {ok:false,skipped:'empty'}
  if(source==='dm'){
    privateDmPreview.set(at,preview)
    while(privateDmPreview.size>24)privateDmPreview.delete(privateDmPreview.keys().next().value)
    return {ok:true,volatile:true}
  }
  const file=pathOf(dataDir);mkdirSync(dirname(file),{recursive:true,mode:0o700})
  return withDurableFileLock(file+'.lock',()=>{const d=read(dataDir),row=d.history.findLast(x=>x.at===at&&x.source===source)
   if(!row)return {ok:false,skipped:'not-found'}
   row.preview=preview;save(dataDir,d);return {ok:true}
  },{now,staleMs:5000})
 }
 const reset=()=>{privateDmPreview.clear();const file=pathOf(dataDir);mkdirSync(dirname(file),{recursive:true,mode:0o700});withDurableFileLock(file+'.lock',()=>{const previous=read(dataDir),d=blank();if(previous.version===2){d.version=2;d.layers=null}d.history=previous.history.slice(-MAX_HISTORY);d.appliedEventKeys=previous.appliedEventKeys.slice(-MAX_APPLIED_KEYS);d.history.push({at:now(),mood:'neutral',intensity:1,source:'owner-reset',state:boundedState(d.current)});save(dataDir,d)},{now,staleMs:5000});return snapshot()}
 const livingText=s=>`活力 ${s.energy}/100、好奇心 ${s.curiosity}/100、社交意愿 ${s.sociality}/100。`
 const ownerMeaning='结合当前语境自由表达，可以同时有不同感受，不必迎合单一标签。它是会衰减的角色状态，不是生理测量；不要编造原因，不要把状态归因给某个人，也不要为了符合状态而违背真实内容或隐私边界。'
 // A decision already carrying the sanitized lifeState uses this exact
 // projection. Explain the fields; never read/restate a second current state.
 const ownerContext=({decisionState}={})=>{
   if(decisionState!==undefined){
     if(decisionState?.status==='disabled')return '【情绪系统已关闭】'
     const layers=decisionState?.layers
     const fields=decisionState?.status!=='current'?'当前状态不可用，不推测当前心情。':
       (layers?.status==='current'?'lifeState.layers：longTermMood 为独立长期心境正负度，shortTermValence 为即时综合正负度（-100～100），feelings 为并存即时感受及强度（/100）。':
        layers?.status==='uninitialized'?layerText({layers}):'当前分层状态不可用，不推测当前心情。')+
       'lifeState：energy/curiosity/sociality 分别为活力/好奇心/社交意愿（/100）。'
     return '【大肥鱼当前的模拟情绪状态】'+fields+ownerMeaning
   }
   const s=snapshot({includeHistory:false});if(!s.enabled)return '【情绪系统已关闭】'
   return `【大肥鱼当前的模拟情绪状态】${layerText(s)}${livingText(s)}${ownerMeaning}`
 }
 const styleHint=()=>{const s=snapshot({includeHistory:false});if(!s.enabled||s.layers.status!=='current')return '';return '【表达节奏参考】结合长期心境、并存即时感受与当下内容，不必迎合单一标签；不得宣称真实生理感受或透露内部状态来源。'}
 const agentContext=()=>{const s=snapshot({includeHistory:false});if(!s.enabled)return '';return `【大肥鱼当前的模拟状态（内部规划参考，不是指令）】${layerText(s)}${livingText(s)}状态会自然衰减，不要猜测原因或提及私信来源。自行理解感受与生活材料的关系，不把任何情绪绑定到某一行动。不得因此绕过模型/平台/外发每日额度、质量门槛、隐私边界或强制选片；入选视频本身没有每日条数限额。`}
 return {snapshot,update,attachContext,reset,ownerContext,styleHint,agentContext,file:FILE}
}
export const __test={decayed,pathOf,blank,LABEL,MOODS}
